"""The creator answers for a payment: received (-> paid) or not received (a "paid" invoice goes back to unpaid)."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from features.payments.rules import creator_payment_answer
from main import app
from shared.errors import ConflictError

TODAY = date(2026, 11, 28)


@pytest.mark.parametrize("status", ["pending", "overdue"])
def test_received_marks_an_unpaid_invoice_paid(status):
    assert creator_payment_answer(status, "received", None, TODAY) == "paid"


def test_not_received_reopens_a_paid_invoice():
    assert (
        creator_payment_answer("paid", "not_received", TODAY + timedelta(days=3), TODAY)
        == "pending"
    )
    assert (
        creator_payment_answer("paid", "not_received", TODAY - timedelta(days=1), TODAY)
        == "overdue"
    )
    assert creator_payment_answer("paid", "not_received", None, TODAY) == "pending"


@pytest.mark.parametrize(
    ("status", "answer"),
    [("paid", "received"), ("pending", "not_received"), ("overdue", "not_received")],
)
def test_answers_that_make_no_sense_are_refused(status, answer):
    with pytest.raises(ConflictError):
        creator_payment_answer(status, answer, None, TODAY)


class _FakeMessages:
    def __init__(self) -> None:
        self.sent: list[tuple] = []

    async def send(self, brand_id, creator_id, sender_type, body):
        self.sent.append((brand_id, creator_id, sender_type, body))


@pytest.fixture
def setup(monkeypatch):
    from features.auth.dependencies import ActorContext, get_current_actor
    from features.contracts import Contract
    from features.deals import Deal
    from features.payments import Payment, PaymentService
    from features.payments.router import get_payment_message_service, get_payment_service
    from tests.fakes.access import use_fake_access_repos
    from tests.fakes.fake_repos import (
        FakeActivityLogRepo,
        FakeContractRepo,
        FakeDealRepo,
        FakePaymentRepo,
    )

    brand_id, creator_id, deal_id, contract_id, payment_id = (uuid4() for _ in range(5))
    now = datetime.now(UTC)
    deal_repo, contract_repo, payment_repo = FakeDealRepo(), FakeContractRepo(), FakePaymentRepo()
    deal_repo.data[deal_id] = Deal(
        id=deal_id,
        brand_id=brand_id,
        creator_id=creator_id,
        campaign_name="Decode the Model",
        contact_email="a@b.c",
        status="in_production",
        created_at=now,
        updated_at=now,
    )
    contract_repo.data[contract_id] = Contract(
        id=contract_id, deal_id=deal_id, status="signed", created_at=now, updated_at=now
    )
    payment_repo.data[payment_id] = Payment(
        id=payment_id,
        contract_id=contract_id,
        amount_inr=Decimal("12000"),
        invoice_number="INV-2026-AB12",
        status="pending",
        due_date=now.date() + timedelta(days=10),
        created_at=now,
        updated_at=now,
    )
    use_fake_access_repos(monkeypatch, deal_repo=deal_repo, contract_repo=contract_repo)
    activity, messages = FakeActivityLogRepo(), _FakeMessages()
    app.dependency_overrides[get_payment_service] = lambda: PaymentService(payment_repo, activity)
    app.dependency_overrides[get_payment_message_service] = lambda: messages

    def act_as(actor_type: str, cid=creator_id):
        app.dependency_overrides[get_current_actor] = lambda: ActorContext(
            user_id=uuid4(),
            actor_type=actor_type,
            brand_id=brand_id if actor_type == "brand" else None,
            creator_id=cid if actor_type == "creator" else None,
        )

    act_as("creator")
    yield {
        "client": TestClient(app),
        "url": f"/payments/{payment_id}/creator-answer",
        "payment": lambda: payment_repo.data[payment_id],
        "messages": messages,
        "activity": activity,
        "act_as": act_as,
    }
    app.dependency_overrides.clear()


def test_creator_confirms_the_money_arrived(setup):
    res = setup["client"].post(setup["url"], json={"answer": "received"})
    assert res.status_code == 200 and res.json()["status"] == "paid"
    assert setup["messages"].sent == []
    assert any(e.action == "payment_confirmed_by_creator" for e in setup["activity"].data.values())


def test_creator_disputes_a_paid_invoice_and_the_brand_is_told(setup):
    setup["payment"]().status = "paid"  # the brand marked it paid
    res = setup["client"].post(
        setup["url"], json={"answer": "not_received", "note": "Nothing in my account yet."}
    )
    assert res.status_code == 200 and res.json()["status"] == "pending"
    (sent,) = setup["messages"].sent
    assert sent[2] == "creator"
    assert (
        "INV-2026-AB12" in sent[3]
        and "Decode the Model" in sent[3]
        and "Nothing in my account yet." in sent[3]
    )


def test_nonsense_answers_get_409(setup):
    res = setup["client"].post(setup["url"], json={"answer": "not_received"})  # still pending
    assert res.status_code == 409
    assert "nothing to dispute" in res.json()["detail"]


def test_only_the_creator_on_the_deal_can_answer(setup):
    setup["act_as"]("brand")
    assert setup["client"].post(setup["url"], json={"answer": "received"}).status_code == 403
    setup["act_as"]("creator", uuid4())
    assert setup["client"].post(setup["url"], json={"answer": "received"}).status_code == 403
    assert setup["payment"]().status == "pending"
