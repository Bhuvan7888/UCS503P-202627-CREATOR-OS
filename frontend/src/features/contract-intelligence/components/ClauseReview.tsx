"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, FileText, ScanText } from "lucide-react";
import client from "@/shared/lib/api-client";
import { errorText } from "@/shared/lib/api-error";
import { ClauseCard } from "./ClauseCard";
import { EmptyState } from "@/shared/components/ui/EmptyState";
import { StatusPill } from "@/shared/components/ui/StatusPill";
import type { components } from "@/shared/lib/api-types";
import { contractStatusVariant } from "@/shared/lib/status-variants";
import { CONTRACT_STATUS_LABEL } from "@/features/contracts";
import { HighlightedText } from "./HighlightedText";

type Contract = components["schemas"]["Contract"];
type ClauseCardOut = components["schemas"]["ClauseCardOut"];

/**
 * A contract with its red-flag clause scan: flagged clauses with AI explanations, or the clean contract.
 * Used by the brand app (/contracts/[id]/clauses) and the creator workspace (/dashboard/[ws]/contracts/[id]).
 */
export function ClauseReview({
  id,
  backHref,
  renderActions,
}: {
  id: string;
  backHref: string;
  /** Shown under the header, e.g. the creator's accept / request-changes panel. */
  renderActions?: (contract: Contract, update: (c: Contract) => void) => React.ReactNode;
}) {
  const [contract, setContract] = useState<Contract | null | undefined>(undefined);
  const [clauses, setClauses] = useState<ClauseCardOut[]>([]);
  const [error, setError] = useState(false);
  const [viewMode, setViewMode] = useState<"flags" | "clean">("flags");

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      Promise.all([
        client.GET("/contracts/{id}", { params: { path: { id } } }),
        client.GET("/contracts/{contract_id}/clauses", { params: { path: { contract_id: id } } }),
      ]).then(([contractRes, clausesRes]) => {
        if (contractRes.error) {
          setError(true);
          return;
        }
        setContract(contractRes.data ?? null);
        setClauses(clausesRes.data ?? []);
      }),
    [id],
  );

  useEffect(() => {
    load();
  }, [load]);

  async function scanAgain() {
    // reads the stored file again; scanned pages and images go through OCR (can take ~30 s)
    setScanning(true);
    setScanError(null);
    const { error: e } = await client
      .POST("/contracts/{id}/rescan", { params: { path: { id } } })
      .catch(() => ({ error: undefined }));
    if (e !== undefined) setScanError(errorText(e, "Couldn't scan this contract. Try again."));
    await load();
    setScanning(false);
  }

  if (error) {
    return (
      <EmptyState icon={FileText} message="Couldn't load this contract. Try signing in again." />
    );
  }
  if (contract === undefined) {
    return <div style={{ fontSize: "13px", color: "var(--color-ink-faint)" }}>Loading…</div>;
  }
  if (!contract) {
    return <EmptyState icon={FileText} message="Contract not found." />;
  }

  const flaggedClauses = clauses.filter((c) => c.flag === "red" || c.flag === "yellow");
  const greenCount = clauses.filter((c) => c.flag === "green").length;
  // red first, then yellow, then green; document order within each
  const rank = { red: 0, yellow: 1, green: 2 } as Record<string, number>;
  const ordered = [...clauses].sort((a, b) => (rank[a.flag] ?? 3) - (rank[b.flag] ?? 3));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <Link
            href={backHref}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "13px",
              color: "var(--color-ink-soft)",
              textDecoration: "none",
              fontWeight: 500,
            }}
          >
            <ArrowLeft size={15} /> Back to contracts
          </Link>
          <StatusPill
            status={CONTRACT_STATUS_LABEL[contract.status] ?? contract.status.replace(/_/g, " ")}
            variant={contractStatusVariant(contract.status)}
          />
        </div>

        {/* Option to toggle between Flagged Review and Clean Contract View */}
        <div
          style={{
            display: "flex",
            background: "var(--color-surface-sunken)",
            padding: "3px",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--color-border)",
          }}
        >
          <button
            type="button"
            style={{
              border: "none",
              background: viewMode === "flags" ? "var(--color-surface)" : "transparent",
              color: viewMode === "flags" ? "var(--color-ink)" : "var(--color-ink-faint)",
              padding: "5px 12px",
              borderRadius: "var(--radius-sm)",
              fontSize: "12px",
              fontWeight: 500,
              cursor: "pointer",
              boxShadow: viewMode === "flags" ? "var(--shadow-sm)" : "none",
            }}
            onClick={() => setViewMode("flags")}
          >
            🚩 Clause Review {clauses.length > 0 ? `(${clauses.length})` : ""}
          </button>
          <button
            type="button"
            style={{
              border: "none",
              background: viewMode === "clean" ? "var(--color-surface)" : "transparent",
              color: viewMode === "clean" ? "var(--color-ink)" : "var(--color-ink-faint)",
              padding: "5px 12px",
              borderRadius: "var(--radius-sm)",
              fontSize: "12px",
              fontWeight: 500,
              cursor: "pointer",
              boxShadow: viewMode === "clean" ? "var(--shadow-sm)" : "none",
            }}
            onClick={() => setViewMode("clean")}
          >
            📄 Clean Contract View
          </button>
        </div>
      </div>

      {renderActions?.(contract, setContract)}

      {viewMode === "clean" ? (
        <div
          className="mtile"
          style={{ maxWidth: "840px", margin: "0 auto", width: "100%", padding: "28px 32px" }}
        >
          <div
            style={{
              borderBottom: "1px solid var(--color-border)",
              paddingBottom: "12px",
              marginBottom: "20px",
            }}
          >
            <h1 style={{ fontSize: "18px", fontWeight: 600, color: "var(--color-ink)", margin: 0 }}>
              Contract Agreement
            </h1>
            <p style={{ fontSize: "12px", color: "var(--color-ink-faint)", marginTop: "4px" }}>
              Uploaded on {new Date(contract.created_at).toLocaleDateString()}
            </p>
          </div>

          {contract.raw_text ? (
            <div
              style={{
                fontSize: "13.5px",
                lineHeight: 1.8,
                whiteSpace: "pre-wrap",
                color: "var(--color-ink)",
              }}
            >
              {contract.raw_text}
            </div>
          ) : (
            <div
              style={{
                fontSize: "13px",
                color: "var(--color-ink-faint)",
                padding: "24px 0",
                textAlign: "center",
              }}
            >
              No text yet: this file hasn&apos;t been read. Switch to Clause Review and use
              &quot;Scan again&quot;.
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "16px" }}>
          <div
            className="mtile"
            style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "20px" }}
          >
            <div
              className="lbl"
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
            >
              <span>Full contract text</span>
              {flaggedClauses.length > 0 && (
                <span style={{ fontSize: "11px", color: "var(--color-danger)", fontWeight: 500 }}>
                  Highlights indicate detected risks
                </span>
              )}
            </div>
            {contract.raw_text ? (
              <div
                style={{
                  fontSize: "13px",
                  lineHeight: 1.7,
                  whiteSpace: "pre-wrap",
                  maxHeight: "70vh",
                  overflowY: "auto",
                }}
              >
                <HighlightedText fullText={contract.raw_text} clauses={clauses} />
              </div>
            ) : (
              <div style={{ fontSize: "12px", color: "var(--color-ink-faint)" }}>
                No text yet: this file hasn&apos;t been read. Use &quot;Scan again&quot; on the
                right.
              </div>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div className="lbl">
                Clauses
                {clauses.length > 0 &&
                  ` (${clauses.length}): ${flaggedClauses.length} red · ${greenCount} green`}
              </div>
              {clauses.length === 0 ? (
                <div
                  className="mtile"
                  style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "16px" }}
                >
                  <div style={{ fontWeight: 600, fontSize: "13px", color: "var(--color-ink)" }}>
                    Not scanned yet
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--color-ink-soft)" }}>
                    No text could be read from this file when it was uploaded (for example a scanned
                    or photographed contract). Scan it again: images and scanned pages are read with
                    OCR, then every clause is checked.
                  </div>
                  {scanError && (
                    <div role="alert" style={{ fontSize: "12px", color: "var(--color-danger)" }}>
                      {scanError}
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn btn-row"
                    style={{ alignSelf: "flex-start" }}
                    disabled={scanning}
                    onClick={scanAgain}
                  >
                    <ScanText size={14} /> {scanning ? "Reading the document…" : "Scan again"}
                  </button>
                </div>
              ) : (
                <>
                  {flaggedClauses.length === 0 && (
                    <div
                      className="mtile"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                        padding: "16px",
                        borderLeft: "4px solid var(--color-success)",
                      }}
                    >
                      <CheckCircle2
                        size={20}
                        style={{ color: "var(--color-success)", flexShrink: 0 }}
                      />
                      <div style={{ fontSize: "12px", color: "var(--color-ink-soft)" }}>
                        <strong style={{ color: "var(--color-ink)" }}>
                          No risky clauses found.
                        </strong>{" "}
                        All {clauses.length} clauses passed the creator-protection checks.
                      </div>
                    </div>
                  )}
                  {ordered.map((clause) => (
                    <ClauseCard
                      key={clause.id}
                      clauseText={clause.raw_text}
                      clauseType={clause.clause_type}
                      flagColor={clause.flag}
                      flagReason={clause.flag_reason_code}
                      llmExplanation={clause.llm_explanation}
                    />
                  ))}
                </>
              )}
            </div>

            <div className="mtile" style={{ padding: "16px" }}>
              <div className="lbl" style={{ marginBottom: "6px" }}>
                About Creator Protection
              </div>
              <p
                style={{
                  fontSize: "12px",
                  color: "var(--color-ink-soft)",
                  lineHeight: 1.5,
                  margin: 0,
                }}
              >
                Creator OS automatically highlights high-risk terms such as perpetual usage rights,
                unlimited revisions, and unpaid whitelisting to help protect your creative rights
                before signing.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
