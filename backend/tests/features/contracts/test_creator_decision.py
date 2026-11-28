"""Creator answers a contract: accept it or ask for changes (POST /contracts/{id}/creator-decision)."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from features.contracts.rules import creator_decision, deal_stage_after_contract
from main import app
from shared.errors import ConflictError


@pytest.mark.parametrize("status", ["draft", "uploaded", "pending_review"])
def test_accept_marks_the_contract_accepted(status):
    assert creator_decision(status, "accept") == ("signed", "completed")


@pytest.mark.parametrize("status", ["draft", "uploaded", "signed", "pending_review"])
def test_request_changes_sends_it_back_to_draft(status):
    assert creator_decision(status, "request_changes") == ("draft", "ongoing")


@pytest.mark.parametrize(
    ("status", "decision"),
    [
        ("void", "accept"),
        ("signed", "accept"),
        ("void", "request_changes"),
    ],
)
def test_contracts_that_cannot_be_answered(status, decision):
    with pytest.raises(ConflictError):
        creator_decision(status, decision)


def test_deal_stage_follows_the_contract():
    assert deal_stage_after_contract("contracted", "uploaded", "signed") == "in_production"
    assert deal_stage_after_contract("in_production", "signed", "draft") == "negotiating"
    assert deal_stage_after_contract("lead", "uploaded", "draft") is None


class _FakeMessages:
    def __init__(self) -> None:
        self.sent: list[tuple] = []

    async def send(self, brand_id, creator_id, sender_type, body):
        self.sent.append((brand_id, creator_id, sender_type, body))


@pytest.fixture
def setup(monkeypatch):
    from features.auth.dependencies import ActorContext, get_current_actor
    from features.contracts import Contract, ContractService
    from features.contracts.router import (
        get_contract_service,
        get_decision_deal_service,
        get_decision_message_service,
    )
    from features.deals import Deal, DealService
    from tests.fakes.access import use_fake_access_repos
    from tests.fakes.fake_repos import FakeActivityLogRepo, FakeContractRepo, FakeDealRepo

    brand_id, creator_id, deal_id, contract_id = uuid4(), uuid4(), uuid4(), uuid4()
    now = datetime.now(UTC)
    deal_repo = FakeDealRepo()
    deal_repo.data[deal_id] = Deal(
        id=deal_id,
        brand_id=brand_id,
        creator_id=creator_id,
        campaign_name="Decode the Model",
        contact_email="a@b.c",
        status="contracted",
        created_at=now,
        updated_at=now,
    )
    contract_repo = FakeContractRepo()
    contract_repo.data[contract_id] = Contract(
        id=contract_id, deal_id=deal_id, status="uploaded", created_at=now, updated_at=now
    )
    use_fake_access_repos(monkeypatch, deal_repo=deal_repo, contract_repo=contract_repo)
    messages = _FakeMessages()
    activity = FakeActivityLogRepo()
    app.dependency_overrides[get_contract_service] = lambda: ContractService(
        contract_repo, activity
    )
    app.dependency_overrides[get_decision_deal_service] = lambda: DealService(deal_repo, activity)
    app.dependency_overrides[get_decision_message_service] = lambda: messages

    def act_as(actor_type: str, cid=creator_id):
        app.dependency_overrides[get_current_actor] = lambda: ActorContext(
            user_id=uuid4(),
            actor_type=actor_type,
            brand_id=brand_id if actor_type == "brand" else None,
            creator_id=cid if actor_type == "creator" else None,
        )

    act_as("creator")
    state = {
        "client": TestClient(app),
        "url": f"/contracts/{contract_id}/creator-decision",
        "contract": lambda: contract_repo.data[contract_id],
        "deal": lambda: deal_repo.data[deal_id],
        "messages": messages,
        "act_as": act_as,
    }
    yield state
    app.dependency_overrides.clear()


def test_creator_accepts(setup):
    res = setup["client"].post(setup["url"], json={"decision": "accept"})
    assert res.status_code == 200
    assert (res.json()["status"], res.json()["creator_status"]) == ("signed", "completed")
    assert setup["deal"]().status == "in_production"
    assert setup["messages"].sent == []


def test_creator_requests_changes_and_the_brand_gets_the_note_in_chat(setup):
    res = setup["client"].post(
        setup["url"],
        json={"decision": "request_changes", "note": "Limit usage rights to 6 months."},
    )
    assert res.status_code == 200
    assert (setup["contract"]().status, setup["contract"]().creator_status) == ("draft", "ongoing")
    (sent,) = setup["messages"].sent
    assert sent[2] == "creator" and "Limit usage rights to 6 months." in sent[3]
    assert "Decode the Model" in sent[3]


def test_requesting_changes_needs_a_note(setup):
    res = setup["client"].post(setup["url"], json={"decision": "request_changes", "note": "  "})
    assert res.status_code == 422
    assert setup["contract"]().status == "uploaded"


def test_a_flagged_contract_can_still_be_answered(setup):
    setup["contract"]().status = "pending_review"
    res = setup["client"].post(
        setup["url"], json={"decision": "request_changes", "note": "Remove perpetual rights."}
    )
    assert res.status_code == 200
    assert setup["contract"]().status == "draft"


def test_a_voided_contract_cannot_be_answered(setup):
    setup["contract"]().status = "void"
    res = setup["client"].post(setup["url"], json={"decision": "accept"})
    assert res.status_code == 409
    assert "voided" in res.json()["detail"]


def test_only_the_creator_on_the_deal_can_answer(setup):
    setup["act_as"]("brand")
    assert setup["client"].post(setup["url"], json={"decision": "accept"}).status_code == 403
    setup["act_as"]("creator", uuid4())  # another creator
    assert setup["client"].post(setup["url"], json={"decision": "accept"}).status_code == 403
    assert setup["contract"]().status == "uploaded"
