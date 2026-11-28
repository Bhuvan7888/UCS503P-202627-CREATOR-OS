"""Brand contract upload: safe storage keys, PDF-only, size limit.

Supabase Storage rejected non-ASCII filenames (an en dash, a curly apostrophe), which made the
upload fail with a 500 on the live site; same-named uploads also overwrote an earlier contract's file.
"""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from features.contracts.contract_pdf import generate_sample_contract_pdf
from features.contracts.rules import MAX_CONTRACT_BYTES, contract_storage_key, is_pdf
from main import app

DEAL = uuid4()


@pytest.mark.parametrize(
    ("filename", "expected"),
    [
        ("Decode the Model \u2013 Agreement (final).pdf", "Decode-the-Model-Agreement-final.pdf"),
        ("Bhuvan\u2019s contract.pdf", "Bhuvans-contract.pdf"),
        (
            "Screenshot 2026-11-28 at 11.38.00\u202fAM.pdf",
            "Screenshot-2026-11-28-at-11.38.00-AM.pdf",
        ),
        ("contract", "contract.pdf"),
        ("", "contract.pdf"),
        (None, "contract.pdf"),
        ("../../etc/passwd.pdf", "etc-passwd.pdf"),
    ],
)
def test_storage_key_is_ascii_unique_and_stays_in_the_deal_folder(filename, expected):
    key = contract_storage_key(DEAL, filename, "ab12cd34")
    assert key == f"contracts/{DEAL}/ab12cd34-{expected}"
    assert key.isascii()


def test_is_pdf_checks_the_header():
    assert is_pdf(generate_sample_contract_pdf())
    assert is_pdf(b"\n\n%PDF-1.7 rest")
    assert not is_pdf(b"PK\x03\x04 a docx/zip file")
    assert not is_pdf(b"")


class _FakeStorage:
    def __init__(self) -> None:
        self.paths: list[str] = []

    async def upload_file(self, bucket: str, path: str, content: bytes) -> str:
        self.paths.append(path)
        return path


class _FakeScan:
    async def scan_contract(self, contract_id, clauses):  # the scan itself is tested elsewhere
        return []


@pytest.fixture
def upload(monkeypatch):
    from features.auth.dependencies import ActorContext, get_current_brand
    from features.contract_intelligence.dependencies import get_contract_intelligence_service
    from features.contracts import ContractService
    from features.contracts.router import get_contract_service, get_storage
    from features.deals import Deal
    from tests.fakes.access import use_fake_access_repos
    from tests.fakes.fake_repos import FakeActivityLogRepo, FakeContractRepo, FakeDealRepo

    brand_id, deal_id = uuid4(), uuid4()
    deal_repo = FakeDealRepo()
    deal_repo.data[deal_id] = Deal(
        id=deal_id,
        brand_id=brand_id,
        creator_id=uuid4(),
        campaign_name="c",
        contact_email="a@b.c",
        status="lead",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    contract_repo = FakeContractRepo()
    use_fake_access_repos(monkeypatch, deal_repo=deal_repo, contract_repo=contract_repo)
    storage = _FakeStorage()
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_contract_service] = lambda: ContractService(
        contract_repo, FakeActivityLogRepo()
    )
    app.dependency_overrides[get_contract_intelligence_service] = lambda: _FakeScan()
    app.dependency_overrides[get_current_brand] = lambda: ActorContext(
        user_id=uuid4(), actor_type="brand", brand_id=brand_id
    )
    yield TestClient(app), deal_id, storage
    app.dependency_overrides.clear()


def test_upload_with_a_non_ascii_name_is_stored_under_a_safe_unique_key(upload):
    client, deal_id, storage = upload
    pdf = generate_sample_contract_pdf()
    name = "Bhuvan\u2019s contract.pdf"
    first = client.post(
        f"/deals/{deal_id}/contracts", files={"file": (name, pdf, "application/pdf")}
    )
    second = client.post(
        f"/deals/{deal_id}/contracts", files={"file": (name, pdf, "application/pdf")}
    )
    assert first.status_code == second.status_code == 200
    assert len(set(storage.paths)) == 2  # the second upload does not overwrite the first
    assert all(p.isascii() and p.endswith("-Bhuvans-contract.pdf") for p in storage.paths)
    assert first.json()["file_path"] == storage.paths[0]


def test_non_pdf_upload_is_refused_with_a_clear_message(upload):
    client, deal_id, storage = upload
    res = client.post(
        f"/deals/{deal_id}/contracts",
        files={"file": ("contract.docx", b"PK\x03\x04", "application/zip")},
    )
    assert res.status_code == 400
    assert "Only PDF" in res.json()["detail"]
    assert storage.paths == []


def test_oversized_upload_is_refused(upload):
    client, deal_id, storage = upload
    big = b"%PDF-1.7\n" + b"0" * MAX_CONTRACT_BYTES
    res = client.post(
        f"/deals/{deal_id}/contracts", files={"file": ("big.pdf", big, "application/pdf")}
    )
    assert res.status_code == 413
    assert storage.paths == []
