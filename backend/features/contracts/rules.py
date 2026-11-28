"""Contract status transition rules, and what an uploaded contract file must look like."""

import re
import unicodedata
from typing import Literal
from uuid import UUID

from shared.errors import ConflictError

MAX_CONTRACT_BYTES = 10 * 1024 * 1024


# What a contract file may be: a PDF (with or without a text layer) or an image of the contract.
CONTRACT_MIME = {
    "pdf": "application/pdf",
    "png": "image/png",
    "jpg": "image/jpeg",
    "webp": "image/webp",
}


def contract_file_kind(content: bytes) -> str | None:
    """'pdf', 'png', 'jpg' or 'webp' from the file's leading bytes (not its name), else None."""
    # The PDF header may appear anywhere in the first 1 KB (some generators prepend bytes).
    if b"%PDF-" in content[:1024]:
        return "pdf"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if content.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "webp"
    return None


def contract_storage_key(deal_id: UUID, filename: str | None, unique: str, ext: str = "pdf") -> str:
    """Storage key for an uploaded contract.

    Supabase Storage rejects non-ASCII keys (macOS names often carry an en dash, a curly apostrophe or a
    narrow no-break space), so the name is reduced to ASCII; the unique prefix stops a same-named upload
    replacing an earlier contract's file.
    """
    ascii_name = unicodedata.normalize("NFKD", filename or "").encode("ascii", "ignore").decode()
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", ascii_name)
    stem = re.sub(r"-+\.", ".", stem).strip("-.")
    stem = (
        re.sub(r"\.(pdf|png|jpe?g|webp)$", "", stem, flags=re.IGNORECASE)[:100].strip("-.")
        or "contract"
    )
    return f"contracts/{deal_id}/{unique}-{stem}.{ext}"


def is_valid_contract_transition(from_status: str, to_status: str) -> bool:
    """
    Valid transitions:
    - draft <-> uploaded <-> signed
    - any -> void (brand-only, any time)
    - any -> pending_review (forced by an open escalation, Phase 2)
    - void -> draft | uploaded | signed (reverting accidental void)
    - pending_review -> draft | uploaded | signed
    """
    if to_status == "void":
        return True
    if to_status == "pending_review":
        return True

    contract_active_statuses = {"draft", "uploaded", "signed"}
    if from_status in contract_active_statuses and to_status in contract_active_statuses:
        return True

    if from_status in ("void", "pending_review") and to_status in contract_active_statuses:
        return True

    return False


CreatorDecision = Literal["accept", "request_changes"]


def creator_decision(status: str, decision: CreatorDecision) -> tuple[str, str]:
    """(new contract status, creator_status) after the creator answers a contract.

    Accept -> signed (shown as "Accepted"); request changes -> back to draft for the brand to revise. Flagged
    contracts (pending_review) can be answered too: pushing back on red flags is the point, and accepting one is the
    creator's informed choice (the rules only flag). A voided contract can't be answered, and an accepted one can't
    be accepted again. creator_status uses the existing values: completed = accepted, ongoing = changes requested.
    """
    if status == "void":
        raise ConflictError("The brand voided this contract.")
    if decision == "accept":
        if status == "signed":
            raise ConflictError("You already accepted this contract.")
        return "signed", "completed"
    return "draft", "ongoing"


def deal_stage_after_contract(deal_status: str, from_status: str, to_status: str) -> str | None:
    """The deal stage that follows a contract status change (same rule as the brand's deal page)."""
    if to_status == "signed":
        return "in_production"
    if from_status == "signed" and to_status == "uploaded":
        return "contracted"
    if to_status == "draft" and deal_status in ("in_production", "contracted"):
        return "negotiating"
    return None
