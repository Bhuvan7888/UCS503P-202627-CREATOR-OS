from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from features.activity_log.supabase_repository import SupabaseActivityLogRepo
from features.auth.dependencies import (
    ActorContext,
    get_current_actor,
    get_current_brand,
)
from features.deals.dependencies import load_accessible_deal
from features.deliverables.models import (
    Deliverable,
    DeliverableCreateRequest,
    DeliverableStatusUpdateRequest,
)
from features.deliverables.service import DeliverableService
from features.deliverables.supabase_repository import SupabaseDeliverableRepo
from shared.errors import InvalidStatusTransition, PermissionDeniedError
from shared.http_errors import map_errors
from shared.pagination import clamp_page_size
from shared.supabase_client import get_supabase_client

router = APIRouter(tags=["deliverables"])


def get_deliverable_service() -> DeliverableService:
    client = get_supabase_client(service_role=True)
    return DeliverableService(
        deliverable_repo=SupabaseDeliverableRepo(client),
        activity_log_repo=SupabaseActivityLogRepo(client),
    )


@router.get("/deliverables", response_model=list[Deliverable])
async def list_deliverables(
    limit: int = 50,
    offset: int = 0,
    actor: ActorContext = Depends(get_current_actor),
    service: DeliverableService = Depends(get_deliverable_service),
):
    limit = clamp_page_size(limit)
    if actor.actor_type == "creator":
        return await service.list_for_creator(actor.creator_id, limit, offset)
    return await service.list_for_brand(actor.brand_id, limit, offset)


@router.post("/deals/{deal_id}/deliverables", response_model=Deliverable)
async def create_deliverable(
    deal_id: UUID,
    request: DeliverableCreateRequest,
    actor: ActorContext = Depends(get_current_brand),
    service: DeliverableService = Depends(get_deliverable_service),
):
    # Ensure URL deal_id matches body deal_id
    if request.deal_id != deal_id:
        raise HTTPException(status_code=400, detail="Deal ID mismatch")
    await load_accessible_deal(deal_id, actor)
    return await service.create_deliverable(
        request, actor.brand_id, actor.actor_id, actor.actor_type
    )


@router.patch("/deliverables/{id}/status", response_model=Deliverable)
async def update_deliverable_status(
    id: UUID,
    request: DeliverableStatusUpdateRequest,
    deal_id: UUID,
    actor: ActorContext = Depends(get_current_actor),
    service: DeliverableService = Depends(get_deliverable_service),
):
    deliverable = await service.deliverable_repo.get(id)
    if deliverable is None:
        raise HTTPException(status_code=404, detail="Deliverable not found")
    # The deal comes from the deliverable itself; the deal_id query parameter is kept for
    # API compatibility but never trusted.
    deal = await load_accessible_deal(deliverable.deal_id, actor)
    if deal.brand_id is None:
        raise HTTPException(status_code=400, detail="This deal has no brand.")
    with map_errors({InvalidStatusTransition: 400, ValueError: 404, PermissionDeniedError: 403}):
        # The deal's brand, not the caller's: a creator has no brand_id, and passing None made every creator
        # status change fail (the activity-log entry was invalid, reported as a 404).
        return await service.update_status(
            id, request, actor.actor_id, actor.actor_type, deal.brand_id, deal.id, actor.creator_id
        )
