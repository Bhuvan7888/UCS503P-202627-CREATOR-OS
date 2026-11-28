"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FileText, Upload } from "lucide-react";
import { PageHeader } from "@/shared/components/shell/PageHeader";
import { StatusPill } from "@/shared/components/ui/StatusPill";
import { postWithSession } from "@/shared/lib/api-client";
import { nameById, useContracts, useCreators, useDeals } from "@/shared/lib/brand-queries";
import { contractStatusVariant } from "@/shared/lib/status-variants";
import page from "@/shared/components/shell/page.module.css";
import { CONTRACT_STATUS_LABEL } from "./constants/contract-status";

/** What the creator did with the contract (`creator_status`: completed = accepted, ongoing = changes requested). */
const CREATOR_RESPONSE: Record<string, string> = {
  completed: "Accepted",
  ongoing: "Changes requested",
};

/** Brand: every contract across deals, with an upload form; status changes happen on the deal page. */
export default function ContractsPage() {
  const contracts = useContracts();
  const creators = useCreators().data;
  const deals = useDeals().data;
  const names = nameById(creators);
  const [creator, setCreator] = useState("all");
  const [status, setStatus] = useState("all");
  const [uploadDeal, setUploadDeal] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const file = (formEl.elements.namedItem("file") as HTMLInputElement).files?.[0];
    if (!file || !uploadDeal) return;
    setUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    const res = await postWithSession(`/deals/${uploadDeal}/contracts`, file).catch(() => null);
    setUploading(false);
    if (!res?.ok) {
      // the API explains refusals ("Only PDF files…", "larger than 10 MB")
      const detail = res && (await res.json().catch(() => null))?.detail;
      setUploadError(typeof detail === "string" ? detail : "Couldn't upload the contract.");
      return;
    }
    formEl.reset();
    setUploadNotice("Uploaded and scanned. The creator can now review and accept it.");
    await contracts.refresh();
  }

  const dealOf = (dealId?: string | null) => deals?.find((d) => d.id === dealId);
  const visible = (contracts.data ?? []).filter(
    (c) =>
      (status === "all" || c.status === status) &&
      (creator === "all" || dealOf(c.deal_id)?.creator_id === creator),
  );

  return (
    <>
      <PageHeader
        base="/brand"
        icon={FileText}
        title="Contracts"
        subtitle="Upload a contract for a creator, and track who has accepted"
      />
      {contracts.error && !contracts.data && (
        <p className={page.errorBox} role="alert">
          Couldn&apos;t load contracts. Try refreshing.
        </p>
      )}
      <section className={page.card} aria-label="Upload a contract" style={{ marginBottom: 16 }}>
        <h2>Upload a contract</h2>
        {uploadNotice && (
          <p className={page.notice} role="status">
            {uploadNotice}
          </p>
        )}
        {uploadError && (
          <p className={page.errorBox} role="alert">
            {uploadError}
          </p>
        )}
        <form className={page.inlineForm} onSubmit={upload}>
          <label>
            Deal
            <select
              className="field"
              required
              value={uploadDeal}
              onChange={(e) => setUploadDeal(e.target.value)}
            >
              <option value="">Choose a deal…</option>
              {(deals ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.campaign_name} · {names[d.creator_id] ?? "creator"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Contract (PDF or image, up to 10 MB)
            <input
              name="file"
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              required
              className="field"
            />
          </label>
          {/* the upload also runs the red-flag clause scan, which can take a few seconds */}
          <button className="btn btn-row" type="submit" disabled={uploading}>
            <Upload size={14} /> {uploading ? "Uploading & scanning…" : "Upload"}
          </button>
        </form>
      </section>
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
          {Object.entries(CONTRACT_STATUS_LABEL).map(([value, label]) => (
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
              <th>Deal</th>
              <th>Creator</th>
              <th>Status</th>
              <th>Creator response</th>
              <th>Uploaded</th>
              <th>Clauses</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => {
              const deal = dealOf(c.deal_id);
              return (
                <tr key={c.id}>
                  <td>
                    <Link href={`/deals/${c.deal_id}`}>{deal?.campaign_name ?? "Open deal"}</Link>
                  </td>
                  <td>{deal ? (names[deal.creator_id] ?? "—") : "—"}</td>
                  <td>
                    <StatusPill
                      status={CONTRACT_STATUS_LABEL[c.status] ?? c.status}
                      variant={contractStatusVariant(c.status)}
                    />
                  </td>
                  <td>
                    {CREATOR_RESPONSE[c.creator_status ?? ""] ??
                      (c.status === "signed" ? "Marked accepted by you" : "Not answered yet")}
                  </td>
                  <td>{new Date(c.created_at).toLocaleDateString()}</td>
                  <td>
                    <Link href={`/contracts/${c.id}/clauses`}>Review clauses →</Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className={page.empty}>
            {!contracts.data
              ? "Loading…"
              : contracts.data.length
                ? "No contracts match these filters."
                : "No contracts yet. Upload one above."}
          </p>
        )}
      </div>
    </>
  );
}
