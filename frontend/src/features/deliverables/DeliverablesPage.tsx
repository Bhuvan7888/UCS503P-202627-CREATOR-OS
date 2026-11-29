"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, Package, RotateCcw } from "lucide-react";
import client from "@/shared/lib/api-client";
import { PageHeader } from "@/shared/components/shell/PageHeader";
import { StatusPill } from "@/shared/components/ui/StatusPill";
import { nameById, useCreators, useDeals, useDeliverables } from "@/shared/lib/brand-queries";
import page from "@/shared/components/shell/page.module.css";
import { DELIVERABLE_STATUS_LABEL } from "./constants/deliverable-status";
import { deliverableStatusVariant } from "./utils/deliverable-status.utils";

/** Brand: every deliverable across deals. Adding one or changing its status happens on the deal page. */
export default function DeliverablesPage() {
  const deliverables = useDeliverables();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, dealId: string, status: "approved" | "revision_requested") {
    setBusy(id);
    setError(null);
    const { error: e } = await client
      .PATCH("/deliverables/{id}/status", {
        params: { path: { id }, query: { deal_id: dealId } },
        body: { status },
      })
      .catch(() => ({ error: true }));
    setBusy(null);
    if (e) setError("Couldn't update the deliverable. Try again.");
    await deliverables.refresh();
  }
  const creators = useCreators().data;
  const deals = useDeals().data;
  const names = nameById(creators);
  const [creator, setCreator] = useState("all");
  const [status, setStatus] = useState("all");

  const dealOf = (dealId: string) => deals?.find((d) => d.id === dealId);
  const visible = (deliverables.data ?? []).filter(
    (d) =>
      (status === "all" || d.status === status) &&
      (creator === "all" || dealOf(d.deal_id)?.creator_id === creator),
  );

  return (
    <>
      <PageHeader
        base="/brand"
        icon={Package}
        title="Deliverables"
        subtitle="What creators deliver across your deals. Approve delivered work here; add new ones on the deal page."
      />
      {error && (
        <p className={page.errorBox} role="alert">
          {error}
        </p>
      )}
      {deliverables.error && !deliverables.data && (
        <p className={page.errorBox} role="alert">
          Couldn&apos;t load deliverables. Try refreshing.
        </p>
      )}
      <div className={page.filters}>
        <select
          className="field"
          value={creator}
          onChange={(e) => setCreator(e.target.value)}
          aria-label="Filter by creator"
        >
          <option value="all">All creators</option>
          {(creators ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
            </option>
          ))}
        </select>
        <select
          className="field"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          {Object.entries(DELIVERABLE_STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className={page.tableWrap}>
        <table className={page.table}>
          <thead>
            <tr>
              <th>Deliverable</th>
              <th>Deal</th>
              <th>Creator</th>
              <th>Status</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((d) => {
              const deal = dealOf(d.deal_id);
              return (
                <tr key={d.id}>
                  <td>
                    <span className={page.grow}>
                      {d.title}
                      <small>{d.description}</small>
                    </span>
                  </td>
                  <td>
                    <Link href={`/deals/${d.deal_id}`}>{deal?.campaign_name ?? "Open deal"}</Link>
                  </td>
                  <td>{deal ? (names[deal.creator_id] ?? "—") : "—"}</td>
                  <td>
                    <StatusPill
                      status={DELIVERABLE_STATUS_LABEL[d.status] ?? d.status}
                      variant={deliverableStatusVariant(d.status)}
                    />
                  </td>
                  <td>{new Date(d.updated_at ?? d.created_at).toLocaleDateString()}</td>
                  <td>
                    {d.status === "submitted" ? (
                      <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-row"
                          disabled={busy === d.id}
                          aria-label={`Approve ${d.title}`}
                          onClick={() => decide(d.id, d.deal_id, "approved")}
                        >
                          <Check size={14} /> Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-row"
                          disabled={busy === d.id}
                          aria-label={`Request a revision of ${d.title}`}
                          onClick={() => decide(d.id, d.deal_id, "revision_requested")}
                        >
                          <RotateCcw size={14} /> Request revision
                        </button>
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className={page.empty}>
            {!deliverables.data
              ? "Loading…"
              : deliverables.data.length
                ? "No deliverables match these filters."
                : "No deliverables yet — add one from a deal."}
          </p>
        )}
      </div>
    </>
  );
}
