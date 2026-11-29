"use client";

import React, { useEffect, useState } from "react";
import { Check, Receipt, TriangleAlert } from "lucide-react";
import client from "@/shared/lib/api-client";
import { errorText } from "@/shared/lib/api-error";
import type { components } from "@/shared/lib/api-types";
import { StatusPill } from "@/shared/components/ui/StatusPill";
import { paymentStatusVariant } from "@/shared/lib/status-variants";
import { PageHeader } from "@/shared/components/shell/PageHeader";
import { useWorkspace } from "@/features/workspaces";
import styles from "./workspace-payments.module.css";

type Payment = components["schemas"]["Payment"];
type PlatformDeal = components["schemas"]["PlatformDeal"];

const STATUS_LABEL: Record<string, string> = {
  paid: "Paid",
  pending: "Pending",
  overdue: "Overdue",
};
const inr = (n: number | string) => `₹${Number(n).toLocaleString("en-IN")}`;
const day = (d: string) =>
  new Date(d.length === 10 ? `${d}T00:00` : d).toLocaleDateString("en-GB", { dateStyle: "medium" });

/** Creator workspace: invoices brands raised on your Creator OS deals; confirm the money arrived, or say it didn't. */
export default function WorkspacePaymentsPage() {
  const { workspace, base } = useWorkspace();
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [dealOfContract, setDealOfContract] = useState<Record<string, PlatformDeal | undefined>>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [disputing, setDisputing] = useState<string | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    Promise.all([
      client.GET("/payments", { params: { query: { limit: 100 } } }),
      client.GET("/contracts", { params: { query: { limit: 100 } } }),
      client.GET("/workspaces/{workspace}/crm/platform-deals", {
        params: { path: { workspace: workspace.slug } },
      }),
    ]).then(([list, contracts, platform]) => {
      if (list.error || !list.data) return setError("Couldn't load your payments.");
      const deals = Object.fromEntries((platform.data ?? []).map((d) => [d.id, d]));
      setDealOfContract(
        Object.fromEntries(
          (contracts.data ?? []).map((c) => [c.id, c.deal_id ? deals[c.deal_id] : undefined]),
        ),
      );
      setPayments(list.data);
    });
  }, [workspace.slug]);

  async function answer(p: Payment, kind: "received" | "not_received") {
    setBusy(p.id);
    setError(null);
    setNotice(null);
    const { data, error: e } = await client
      .POST("/payments/{payment_id}/creator-answer", {
        params: { path: { payment_id: p.id } },
        body: { answer: kind, note: kind === "not_received" ? note : null },
      })
      .catch(() => ({ data: undefined, error: undefined }));
    setBusy(null);
    if (!data) {
      setError(errorText(e, "Couldn't save your answer. Try again."));
      return;
    }
    setPayments((list) => list?.map((x) => (x.id === data.id ? data : x)) ?? null);
    setDisputing(null);
    setNote("");
    setNotice(
      kind === "received"
        ? `Marked ${p.invoice_number} as paid. The brand can see it.`
        : `Told the brand ${p.invoice_number} hasn't arrived (sent in Messages). It's back to unpaid.`,
    );
  }

  return (
    <>
      <PageHeader
        base={base}
        icon={Receipt}
        title="Payments"
        subtitle="Invoices from your brand deals. Confirm when the money arrives, or tell the brand it hasn't."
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
      {payments === null && !error && <p className={styles.muted}>Loading…</p>}
      {payments?.length === 0 && (
        <section className={styles.empty}>
          <Receipt size={28} />
          <h2>No invoices yet</h2>
          <p>When a brand raises an invoice on one of your Creator OS deals, it appears here.</p>
        </section>
      )}
      {!!payments?.length && (
        <ul className={styles.list} aria-label="Invoices">
          {payments.map((p) => {
            const deal = dealOfContract[p.contract_id];
            const paid = p.status === "paid";
            return (
              <li key={p.id}>
                <span className={styles.grow}>
                  <strong>
                    {deal?.campaign_name ?? "Brand deal"} · {inr(p.net_amount_inr)}
                  </strong>
                  <small>
                    {deal?.brand_name ?? "Brand"} · {p.invoice_number || "Invoice"}
                    {p.due_date ? ` · due ${day(p.due_date)}` : ""}
                    {paid && p.paid_at ? ` · paid ${day(p.paid_at)}` : ""}
                  </small>
                </span>
                <StatusPill
                  status={STATUS_LABEL[p.status] ?? p.status}
                  variant={paymentStatusVariant(p.status)}
                />
                {paid ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-row"
                    disabled={busy === p.id}
                    onClick={() => setDisputing(disputing === p.id ? null : p.id)}
                  >
                    <TriangleAlert size={14} /> Not received?
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-row"
                    disabled={busy === p.id}
                    onClick={() => answer(p, "received")}
                  >
                    <Check size={14} /> {busy === p.id ? "Saving…" : "Mark as received"}
                  </button>
                )}
                {disputing === p.id && (
                  <div className={styles.dispute}>
                    <label htmlFor={`note-${p.id}`}>
                      Tell the brand (optional): e.g. when you checked, which account
                    </label>
                    <textarea
                      id={`note-${p.id}`}
                      className="field"
                      rows={2}
                      maxLength={1000}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <div className={styles.actions}>
                      <button
                        type="button"
                        className="btn btn-row"
                        disabled={busy === p.id}
                        onClick={() => answer(p, "not_received")}
                      >
                        {busy === p.id ? "Sending…" : "I haven't received it"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setDisputing(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
