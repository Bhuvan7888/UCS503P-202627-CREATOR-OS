"""Brand CRM rules: closed deals, conversion and the pipeline overview."""

from collections import Counter, defaultdict
from collections.abc import Sequence
from datetime import date

from features.crm.models import BrandCount, CrmDeal, CrmStats, CrmStatus, PlatformDeal

STATUSES: tuple[CrmStatus, ...] = (
    "prospect",
    "pending",
    "negotiating",
    "signed",
    "active",
    "completed",
    "paid",
    "cancelled",
)
CLOSED: frozenset[CrmStatus] = frozenset({"completed", "paid"})
# A Creator OS deal's stage (deals feature) in the CRM's stages, so brand deals count in the creator's CRM.
PLATFORM_TO_CRM_STATUS: dict[str, CrmStatus] = {
    "lead": "prospect",
    "negotiating": "negotiating",
    "contracted": "signed",
    "in_production": "active",
    "completed": "completed",
    "cancelled": "cancelled",
}
TOP_BRANDS = 5
MAX_DEALS_PER_WORKSPACE_VIEW = 1000


def crm_stats(deals: list[CrmDeal], today: date, platform: Sequence[PlatformDeal] = ()) -> CrmStats:
    """KPIs and pipeline for the creator's own CRM deals plus the deals brands made with them on Creator OS
    (counted in INR, under their mapped stage; they have no follow-up dates)."""
    value: defaultdict[str, float] = defaultdict(float)
    by_brand: Counter[str] = Counter()
    statuses: list[str] = []
    for d in deals:
        statuses.append(d.status)
        if d.status != "cancelled":
            value[d.currency] += d.deal_size
            by_brand[d.company_name] += 1
    for p in platform:
        statuses.append(p.crm_status)
        if p.crm_status != "cancelled":
            value["INR"] += p.value_inr or 0
            by_brand[p.brand_name] += 1
    closed = sum(1 for s in statuses if s in CLOSED)
    return CrmStats(
        total=len(statuses),
        value_by_currency=dict(value),
        closed=closed,
        conversion_pct=round(closed * 100 / len(statuses), 1) if statuses else 0.0,
        by_status={s: statuses.count(s) for s in STATUSES},
        top_brands=[BrandCount(name=n, deals=c) for n, c in by_brand.most_common(TOP_BRANDS)],
        follow_ups_due=sum(
            1
            for d in deals
            if d.next_follow_up_date and d.next_follow_up_date <= today and d.status not in CLOSED
        ),
    )
