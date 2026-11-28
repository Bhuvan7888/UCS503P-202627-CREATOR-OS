"""Contract status transition rules, and what an uploaded contract file must look like."""

import re
import unicodedata
from typing import Literal
from uuid import UUID

from shared.errors import ConflictError

MAX_CONTRACT_BYTES = 10 * 1024 * 1024


def is_pdf(content: bytes) -> bool:
    # The PDF header may appear anywhere in the first 1 KB (some generators prepend bytes).
    return b"%PDF-" in content[:1024]


def contract_storage_key(deal_id: UUID, filename: str | None, unique: str) -> str:
    """Storage key for an uploaded contract.

    Supabase Storage rejects non-ASCII keys (macOS names often carry an en dash, a curly apostrophe or a
    narrow no-break space), so the name is reduced to ASCII; the unique prefix stops a same-named upload
    replacing an earlier contract's file.
    """
    ascii_name = unicodedata.normalize("NFKD", filename or "").encode("ascii", "ignore").decode()
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", ascii_name)
    stem = re.sub(r"-+\.", ".", stem).strip("-.")[:100] or "contract"
    if not stem.lower().endswith(".pdf"):
        stem += ".pdf"
    return f"contracts/{deal_id}/{unique}-{stem}"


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
