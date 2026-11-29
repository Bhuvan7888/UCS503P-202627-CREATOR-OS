import uuid
from datetime import date, datetime
from typing import Literal

from shared.errors import ConflictError, InvalidStatusTransition


def validate_mark_paid(current_status: str) -> None:
    if current_status == "paid":
        raise InvalidStatusTransition("Payment", current_status, "paid")
    if current_status != "pending":
        raise InvalidStatusTransition("Payment", current_status, "paid")


def validate_status_change(current_status: str, new_status: str) -> None:
    if new_status not in ("pending", "paid", "overdue"):
        raise InvalidStatusTransition("Payment", current_status, new_status)


def create_invoice() -> str:
    return f"INV-{datetime.now().year}-{uuid.uuid4().hex[:4].upper()}"


CreatorPaymentAnswer = Literal["received", "not_received"]


def creator_payment_answer(
    status: str, answer: CreatorPaymentAnswer, due_date: date | None, today: date
) -> str:
    """The payment status after the creator (who receives the money) answers.

    "received": an unpaid invoice (pending / overdue) becomes paid. "not_received": an invoice the brand marked paid
    goes back to unpaid (overdue when its due date has passed, else pending); the brand is told in Chat.
    """
    if answer == "received":
        if status == "paid":
            raise ConflictError("This invoice is already marked paid.")
        return "paid"
    if status != "paid":
        raise ConflictError(
            "This invoice isn't marked paid, so there's nothing to dispute. Message the brand if it's late."
        )
    return "overdue" if due_date is not None and due_date < today else "pending"
