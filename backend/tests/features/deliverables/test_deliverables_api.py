"""The deliverable flow the creator and brand pages use: the creator marks it delivered, only the brand approves."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from main import app


@pytest.fixture
def setup(monkeypatch):
    from features.auth.dependencies import ActorContext, get_current_actor
    from features.deals import Deal
    from features.deliverables import Deliverable, DeliverableService
    from features.deliverables.router import get_deliverable_service
    from tests.fakes.access import use_fake_access_repos
    from tests.fakes.fake_repos import FakeActivityLogRepo, FakeDealRepo, FakeDeliverableRepo

    brand_id, creator_id, deal_id, item_id = uuid4(), uuid4(), uuid4(), uuid4()
    now = datetime.now(UTC)
    deal_repo = FakeDealRepo()
    deal_repo.data[deal_id] = Deal(
        id=deal_id,
        brand_id=brand_id,
        creator_id=creator_id,
        campaign_name="Protein-Infused Face Wash",
        contact_email="a@b.c",
        status="in_production",
        created_at=now,
        updated_at=now,
    )
    repo = FakeDeliverableRepo()
    repo.data[item_id] = Deliverable(
        id=item_id,
        deal_id=deal_id,
        title="Instagram Reel",
        description="1x Reel",
        status="in_production",
        created_at=now,
        updated_at=now,
    )
    use_fake_access_repos(monkeypatch, deal_repo=deal_repo)
    app.dependency_overrides[get_deliverable_service] = lambda: DeliverableService(
        repo, FakeActivityLogRepo()
    )

    def act_as(actor_type: str):
        app.dependency_overrides[get_current_actor] = lambda: ActorContext(
            user_id=uuid4(),
            actor_type=actor_type,
            brand_id=brand_id if actor_type == "brand" else None,
            creator_id=creator_id if actor_type == "creator" else None,
        )

    client = TestClient(app)

    def set_status(status: str):
        return client.patch(
            f"/deliverables/{item_id}/status",
            params={"deal_id": str(deal_id)},
            json={"status": status},
        )

    yield {"set": set_status, "act_as": act_as, "item": lambda: repo.data[item_id]}
    app.dependency_overrides.clear()


def test_creator_delivers_and_the_brand_approves(setup):
    setup["act_as"]("creator")
    res = setup["set"]("submitted")
    assert res.status_code == 200, res.text
    assert setup["item"]().status == "submitted"
    # the creator can't approve their own work
    assert setup["set"]("approved").status_code == 403
    setup["act_as"]("brand")
    res = setup["set"]("approved")
    assert res.status_code == 200 and res.json()["status"] == "approved"


def test_brand_can_ask_for_a_revision_and_the_creator_delivers_again(setup):
    setup["act_as"]("creator")
    setup["set"]("submitted")
    setup["act_as"]("brand")
    assert setup["set"]("revision_requested").status_code == 200
    setup["act_as"]("creator")
    assert setup["set"]("submitted").status_code == 200
    assert setup["item"]().status == "submitted"
