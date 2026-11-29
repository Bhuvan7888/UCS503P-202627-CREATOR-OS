"use client";

import React, { useEffect, useState } from "react";
import { Package, Play, Send } from "lucide-react";
import client from "@/shared/lib/api-client";
import { errorText } from "@/shared/lib/api-error";
import type { components } from "@/shared/lib/api-types";
import { StatusPill } from "@/shared/components/ui/StatusPill";
import { PageHeader } from "@/shared/components/shell/PageHeader";
import { useWorkspace } from "@/features/workspaces";
import { DELIVERABLE_STATUS_LABEL } from "./constants/deliverable-status";
import { deliverableStatusVariant } from "./utils/deliverable-status.utils";
import styles from "./workspace-deliverables.module.css";

type Deliverable = components["schemas"]["Deliverable"];
type PlatformDeal = components["schemas"]["PlatformDeal"];
type Status = components["schemas"]["DeliverableStatusUpdateRequest"]["status"];

/** The creator's next step for a deliverable; the brand approves or asks for a revision on their side. */
const NEXT: Record<string, { to: Status; label: string; icon: typeof Play }[]> = {
  pending: [{ to: "in_production", label: "Start", icon: Play }],
  in_production: [{ to: "submitted", label: "Mark delivered", icon: Send }],
  editing: [{ to: "submitted", label: "Mark delivered", icon: Send }],
  revision_requested: [
    { to: "in_production", label: "Start revision", icon: Play },
    { to: "submitted", label: "Deliver again", icon: Send },
  ],
};
const WAITING: Record<string, string> = {
  submitted: "Waiting for the brand to approve",
  approved: "Approved by the brand",
  rejected: "Rejected by the brand",
};

/** Creator workspace: what you owe brands on your Creator OS deals; move each one forward until it's approved. */
export default function WorkspaceDeliverablesPage() {
  const { workspace, base } = useWorkspace();
  const [items, setItems] = useState<Deliverable[] | null>(null);
  const [deals, setDeals] = useState<Record<string, PlatformDeal>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      client.GET("/deliverables", { params: { query: { limit: 100 } } }),
      client.GET("/workspaces/{workspace}/crm/platform-deals", {
        params: { path: { workspace: workspace.slug } },
      }),
    ]).then(([list, platform]) => {
      if (list.error || !list.data) return setError("Couldn't load your deliverables.");
      setItems(list.data);
      setDeals(Object.fromEntries((platform.data ?? []).map((d) => [d.id, d])));
    });
  }, [workspace.slug]);

  async function move(d: Deliverable, to: Status) {
    setBusy(d.id);
    setError(null);
    setNotice(null);
    const { data, error: e } = await client
      .PATCH("/deliverables/{id}/status", {
        params: { path: { id: d.id }, query: { deal_id: d.deal_id } },
        body: { status: to },
      })
      .catch(() => ({ data: undefined, error: undefined }));
    setBusy(null);
    if (!data) {
      setError(errorText(e, "Couldn't update the deliverable. Try again."));
      return;
    }
    setItems((list) => list?.map((x) => (x.id === data.id ? data : x)) ?? null);
    setNotice(
      to === "submitted"
        ? `"${d.title}" marked delivered. The brand can now approve it.`
        : `"${d.title}" is in progress.`,
    );
  }

  return (
    <>
      <PageHeader
        base={base}
        icon={Package}
        title="Deliverables"
        subtitle="What you owe brands on your deals. Mark each one delivered; the brand approves it."
      />
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {items === null && !error && <p className={styles.muted}>Loading…</p>}
      {items?.length === 0 && (
        <section className={styles.empty}>
          <Package size={28} />
          <h2>No deliverables yet</h2>
          <p>When a brand adds a deliverable to one of your Creator OS deals, it appears here.</p>
        </section>
      )}
      {!!items?.length && (
        <ul className={styles.list} aria-label="Deliverables">
          {items.map((d) => {
            const deal = deals[d.deal_id];
            return (
              <li key={d.id}>
                <span className={styles.grow}>
                  <strong>{d.title}</strong>
                  <small>
                    {deal ? `${deal.campaign_name} · ${deal.brand_name}` : "Brand deal"}
                    {d.description ? ` · ${d.description}` : ""}
                  </small>
                </span>
                <StatusPill
                  status={DELIVERABLE_STATUS_LABEL[d.status] ?? d.status}
                  variant={deliverableStatusVariant(d.status)}
                />
                {(NEXT[d.status] ?? []).map(({ to, label, icon: Icon }) => (
                  <button
                    key={to}
                    type="button"
                    className={to === "submitted" ? "btn btn-row" : "btn btn-outline btn-row"}
                    disabled={busy === d.id}
                    onClick={() => move(d, to)}
                  >
                    <Icon size={14} /> {label}
                  </button>
                ))}
                {WAITING[d.status] && <small className={styles.muted}>{WAITING[d.status]}</small>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
