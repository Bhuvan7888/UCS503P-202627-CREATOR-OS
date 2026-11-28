"""Brand contract upload: safe storage keys, PDF or image only, size limit, OCR for files without text, rescan.

Supabase Storage rejected non-ASCII filenames (an en dash, a curly apostrophe), which made the upload fail with a 500
on the live site; same-named uploads also overwrote an earlier contract's file. Scanned/photographed contracts had
no text, so they were never scanned until OCR was added.
"""

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from features.contracts.contract_pdf import generate_sample_contract_pdf, read_contract_text
from features.contracts.rules import MAX_CONTRACT_BYTES, contract_file_kind, contract_storage_key
from main import app

DEAL = uuid4()
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x00" * 64
OCR_TEXT = (
    "1. USAGE RIGHTS\nBrand receives perpetual usage rights to all content.\n\n"
    "2. PAYMENT\nBrand pays INR 50,000 within 30 days of invoice."
)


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


def test_storage_key_uses_the_detected_file_type():
    assert contract_storage_key(DEAL, "scan.pdf", "ab12cd34", "jpg").endswith("-scan.jpg")
    assert contract_storage_key(DEAL, "Contract Example.webp", "ab12cd34", "webp").endswith(
        "-Contract-Example.webp"
    )


def test_file_kind_comes_from_the_bytes_not_the_name():
    assert contract_file_kind(generate_sample_contract_pdf()) == "pdf"
    assert contract_file_kind(b"\n\n%PDF-1.7 rest") == "pdf"
    assert contract_file_kind(PNG) == "png"
    assert contract_file_kind(JPG) == "jpg"
    assert contract_file_kind(WEBP) == "webp"
    assert contract_file_kind(b"PK\x03\x04 a docx/zip file") is None
    assert contract_file_kind(b"") is None


class _FakeOcr:
    def __init__(self, text: str = OCR_TEXT, fail: bool = False) -> None:
        self.text, self.fail, self.calls = text, fail, []

    async def transcribe(self, data: bytes, mime_type: str) -> str:
        self.calls.append(mime_type)
        if self.fail:
            raise RuntimeError("OCR down")
        return self.text


@pytest.mark.asyncio
async def test_text_pdfs_skip_ocr_and_scans_use_it():
    ocr = _FakeOcr()
    text, source = await read_contract_text(
        generate_sample_contract_pdf(), "pdf", "application/pdf", ocr
    )
    assert text.strip() and source == "text" and ocr.calls == []
    assert await read_contract_text(PNG, "png", "image/png", ocr) == (OCR_TEXT, "ocr")
    assert ocr.calls == ["image/png"]


@pytest.mark.asyncio
async def test_without_ocr_or_when_it_fails_the_text_is_empty():
    assert await read_contract_text(PNG, "png", "image/png", None) == ("", "no_ocr")
    assert await read_contract_text(PNG, "png", "image/png", _FakeOcr(fail=True)) == (
        "",
        "ocr_failed",
    )


class _FakeStorage:
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}

    @property
    def paths(self) -> list[str]:
        return list(self.files)

    async def upload_file(self, bucket: str, path: str, content: bytes) -> str:
        self.files[path] = content
        return path

    async def download_file(self, bucket: str, path: str) -> bytes | None:
        return self.files.get(path)


class _FakeScan:
    """Stands in for ContractIntelligenceService: records scanned clauses (the flag rules are tested elsewhere)."""

    def __init__(self) -> None:
        self.clauses: dict = {}

    async def scan_contract(self, contract_id, clauses):
        self.clauses[contract_id] = clauses
        return []

    async def get_clauses(self, contract_id):
        return self.clauses.get(contract_id, [])


class _NoLlm:
    async def segment_clauses(self, text):  # forces the rule-based segmentation, no network
        raise RuntimeError("no AI in tests")


@pytest.fixture
def upload(monkeypatch):
    from features.auth.dependencies import ActorContext, get_current_actor, get_current_brand
    from features.contract_intelligence.dependencies import get_contract_intelligence_service
    from features.contracts import ContractService
    from features.contracts.router import get_contract_service, get_ocr, get_storage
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
    monkeypatch.setattr("features.contracts.router.make_llm", lambda: _NoLlm())
    storage, scan, ocr = _FakeStorage(), _FakeScan(), _FakeOcr()
    brand = ActorContext(user_id=uuid4(), actor_type="brand", brand_id=brand_id)
    app.dependency_overrides[get_storage] = lambda: storage
    app.dependency_overrides[get_contract_service] = lambda: ContractService(
        contract_repo, FakeActivityLogRepo()
    )
    app.dependency_overrides[get_contract_intelligence_service] = lambda: scan
    app.dependency_overrides[get_ocr] = lambda: ocr
    app.dependency_overrides[get_current_brand] = lambda: brand
    app.dependency_overrides[get_current_actor] = lambda: brand
    yield {
        "client": TestClient(app),
        "deal_id": deal_id,
        "storage": storage,
        "scan": scan,
        "ocr": ocr,
        "repo": contract_repo,
        "set_ocr": lambda o: app.dependency_overrides.__setitem__(get_ocr, lambda: o),
    }
    app.dependency_overrides.clear()


def _post(u, name: str, data: bytes, mime: str):
    return u["client"].post(f"/deals/{u['deal_id']}/contracts", files={"file": (name, data, mime)})


def test_upload_with_a_non_ascii_name_is_stored_under_a_safe_unique_key(upload):
    pdf = generate_sample_contract_pdf()
    first = _post(upload, "Bhuvan\u2019s contract.pdf", pdf, "application/pdf")
    second = _post(upload, "Bhuvan\u2019s contract.pdf", pdf, "application/pdf")
    assert first.status_code == second.status_code == 200
    paths = upload["storage"].paths
    assert len(set(paths)) == 2  # the second upload does not overwrite the first
    assert all(p.isascii() and p.endswith("-Bhuvans-contract.pdf") for p in paths)
    assert first.json()["file_path"] == paths[0]
    assert upload["ocr"].calls == []  # a PDF with a text layer is read directly


def test_an_image_contract_is_read_by_ocr_and_scanned(upload):
    res = _post(upload, "Contract Example.png", PNG, "image/png")
    assert res.status_code == 200
    contract_id = UUID(res.json()["id"])
    assert upload["ocr"].calls == ["image/png"]
    assert upload["repo"].data[contract_id].raw_text == OCR_TEXT
    assert len(upload["scan"].clauses[contract_id]) == 2  # split on the numbered headings
    assert upload["storage"].paths[0].endswith("-Contract-Example.png")


def test_unsupported_files_are_refused_with_a_clear_message(upload):
    res = _post(upload, "contract.docx", b"PK\x03\x04", "application/zip")
    assert res.status_code == 400
    assert "PDF or an image" in res.json()["detail"]
    assert upload["storage"].paths == []


def test_oversized_upload_is_refused(upload):
    big = b"%PDF-1.7\n" + b"0" * MAX_CONTRACT_BYTES
    res = _post(upload, "big.pdf", big, "application/pdf")
    assert res.status_code == 413
    assert upload["storage"].paths == []


def test_a_contract_uploaded_without_ocr_can_be_scanned_again(upload):
    upload["set_ocr"](None)  # e.g. uploaded before OCR existed: saved, not scanned
    res = _post(upload, "scan.png", PNG, "image/png")
    contract_id = UUID(res.json()["id"])
    assert res.status_code == 200 and contract_id not in upload["scan"].clauses

    upload["set_ocr"](_FakeOcr())
    again = upload["client"].post(f"/contracts/{contract_id}/rescan")
    assert again.status_code == 200
    assert again.json()["raw_text"] == OCR_TEXT
    assert len(upload["scan"].clauses[contract_id]) == 2

    # once it has clauses, it isn't scanned twice
    assert upload["client"].post(f"/contracts/{contract_id}/rescan").status_code == 409


def test_rescan_reports_unreadable_files(upload):
    upload["set_ocr"](_FakeOcr(text=""))
    contract_id = _post(upload, "blank.png", PNG, "image/png").json()["id"]
    res = upload["client"].post(f"/contracts/{contract_id}/rescan")
    assert res.status_code == 422
    assert "couldn't read any text" in res.json()["detail"]


def test_rescan_says_when_the_reader_is_busy_or_missing(upload):
    upload["set_ocr"](_FakeOcr(fail=True))  # e.g. Gemini "503 high demand" on every model
    contract_id = _post(upload, "scan.png", PNG, "image/png").json()["id"]
    busy = upload["client"].post(f"/contracts/{contract_id}/rescan")
    assert busy.status_code == 503 and "busy" in busy.json()["detail"]
    upload["set_ocr"](None)
    missing = upload["client"].post(f"/contracts/{contract_id}/rescan")
    assert missing.status_code == 422 and "isn't set up" in missing.json()["detail"]
