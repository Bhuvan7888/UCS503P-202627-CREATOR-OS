from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from features.activity_log.supabase_repository import SupabaseActivityLogRepo
from features.auth.dependencies import (
    ActorContext,
    get_current_actor,
    get_current_brand,
)
from features.contracts.dependencies import load_accessible_contract
from features.deals.dependencies import load_accessible_deal
from features.messages.service import MessageService
from features.messages.supabase_repository import SupabaseMessageRepo
from features.payments.models import (
    Payment,
    PaymentCreateRequest,
    PaymentStatusUpdateRequest,
)
from features.payments.service import PaymentService
from features.payments.supabase_repository import SupabasePaymentRepo
from shared.errors import ConflictError, InvalidStatusTransition
from shared.http_errors import map_errors
from shared.pagination import clamp_page_size
from shared.supabase_client import get_supabase_client


def get_payment_service() -> PaymentService:
    client = get_supabase_client(service_role=True)
    return PaymentService(
        payment_repo=SupabasePaymentRepo(client),
        activity_log_repo=SupabaseActivityLogRepo(client),
    )


router = APIRouter(prefix="/payments", tags=["Payments"])


async def _accessible_payment_deal(
    payment_id: UUID, actor: ActorContext, service: PaymentService
) -> UUID:
    """Check the caller may act on the payment (via its contract) and return the payment's deal id.
    The contract_id / deal_id path and query parameters are kept for API compatibility but
    never trusted."""
    payment = await service.payment_repo.get(payment_id)
    if payment is None:
        raise HTTPException(status_code=404, detail="Payment not found")
    contract = await load_accessible_contract(payment.contract_id, actor)
    if contract.deal_id is None:
        raise HTTPException(status_code=403, detail="This payment isn't yours")
    return contract.deal_id


@router.post("", response_model=Payment)
async def create_payment(
    request: PaymentCreateRequest,
    deal_id: UUID,
    actor: ActorContext = Depends(get_current_brand),
    service: PaymentService = Depends(get_payment_service),
):
    contract = await load_accessible_contract(request.contract_id, actor)
    if contract.deal_id != deal_id:
        raise HTTPException(status_code=400, detail="Contract does not belong to this deal")
    return await service.create_payment(
        request, actor.brand_id, actor.actor_id, actor.actor_type, deal_id
    )


@router.get("", response_model=list[Payment])
async def list_payments(
    limit: int = 50,
    offset: int = 0,
    actor: ActorContext = Depends(get_current_actor),
    service: PaymentService = Depends(get_payment_service),
):
    limit = clamp_page_size(limit)
    if actor.actor_type == "creator":
        return await service.list_for_creator(actor.creator_id, limit, offset)
    return await service.list_for_brand(actor.brand_id, limit, offset)


@router.patch("/{contract_id}/mark-paid", response_model=Payment)
async def mark_paid(
    contract_id: UUID,
    payment_id: UUID,
    deal_id: UUID,
    actor: ActorContext = Depends(get_current_brand),
    service: PaymentService = Depends(get_payment_service),
):
    deal_id = await _accessible_payment_deal(payment_id, actor, service)
    with map_errors(
        {ValueError: 400, InvalidStatusTransition: 400}, by_message={"Payment not found": 404}
    ):
        return await service.mark_paid(
            payment_id, actor.brand_id, actor.actor_id, actor.actor_type, deal_id
        )


@router.patch("/{contract_id}/status", response_model=Payment)
async def update_payment_status(
    contract_id: UUID,
    request: PaymentStatusUpdateRequest,
    payment_id: UUID,
    deal_id: UUID,
    actor: ActorContext = Depends(get_current_brand),
    service: PaymentService = Depends(get_payment_service),
):
    deal_id = await _accessible_payment_deal(payment_id, actor, service)
    with map_errors(
        {ValueError: 400, InvalidStatusTransition: 400}, by_message={"Payment not found": 404}
    ):
        return await service.update_status(
            payment_id, request.status, actor.brand_id, actor.actor_id, actor.actor_type, deal_id
        )


class CreatorPaymentAnswerRequest(BaseModel):
    answer: Literal["received", "not_received"]
    # optional detail sent to the brand with "not received"
    note: str | None = Field(default=None, max_length=1000)


def get_payment_message_service() -> MessageService:
    return MessageService(SupabaseMessageRepo(get_supabase_client(service_role=True)))


@router.post("/{payment_id}/creator-answer", response_model=Payment)
async def creator_payment_answer(
    payment_id: UUID,
    request: CreatorPaymentAnswerRequest,
    actor: ActorContext = Depends(get_current_actor),
    service: PaymentService = Depends(get_payment_service),
    messages: MessageService = Depends(get_payment_message_service),
):
    """Creator: confirm the payment arrived (-> paid) or say it didn't (a "paid" invoice goes back to unpaid and the
    brand gets a message in Chat)."""
    if actor.actor_type != "creator" or actor.creator_id is None:
        raise HTTPException(
            status_code=403, detail="Only the creator on this deal can answer for a payment."
        )
    deal_id = await _accessible_payment_deal(payment_id, actor, service)
    deal = await load_accessible_deal(deal_id, actor)
    if deal.brand_id is None:
        raise HTTPException(status_code=400, detail="This deal has no brand.")
    with map_errors({ConflictError: 409, ValueError: 404}):
        updated = await service.creator_answer(
            payment_id, request.answer, deal.brand_id, deal_id, actor.actor_id, datetime.now(UTC).date()
        )
    if request.answer == "not_received":
        note = (request.note or "").strip()
        body = (
            f'Invoice {updated.invoice_number} (INR {updated.net_amount_inr:,.0f}) for "{deal.campaign_name}" '
            "was marked paid, but I haven't received the money yet."
        )
        await messages.send(
            deal.brand_id, actor.creator_id, "creator", f"{body}\n\n{note}" if note else body
        )
    return updated
