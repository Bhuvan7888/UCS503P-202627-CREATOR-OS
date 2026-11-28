"use client";

import React, { useState } from "react";
import { Check, MessageSquareWarning } from "lucide-react";
import client from "@/shared/lib/api-client";
import { errorText } from "@/shared/lib/api-error";
import type { components } from "@/shared/lib/api-types";
import page from "@/shared/components/shell/page.module.css";

type Contract = components["schemas"]["Contract"];

/** Creator: accept the contract, or tell the brand what should change (the note goes to them in Chat). */
export function CreatorDecision({
  contract,
  onChange,
}: {
  contract: Contract;
  onChange: (c: Contract) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function decide(decision: "accept" | "request_changes") {
    setBusy(true);
    setError(null);
    const { data, error: e } = await client
      .POST("/contracts/{id}/creator-decision", {
        params: { path: { id: contract.id } },
        body: { decision, note: decision === "request_changes" ? note : null },
      })
      .catch(() => ({ data: undefined, error: undefined }));
    setBusy(false);
    if (!data) {
      setError(errorText(e, "Couldn't send your answer. Try again."));
      return;
    }
    onChange(data);
    setAsking(false);
    setNote("");
    setNotice(
      decision === "accept"
        ? "Contract accepted. The brand can see it."
        : "Sent. The brand got your note in Chat and will upload a revised contract.",
    );
  }

  const blocked = contract.status === "void" ? "The brand voided this contract." : null;
  const accepted = contract.status === "signed";
  const flagged = contract.status === "pending_review";

  return (
    <section className={page.card} aria-label="Your answer">
      <h2>Your answer</h2>
      {notice && (
        <p className={page.notice} role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className={page.errorBox} role="alert">
          {error}
        </p>
      )}
      {blocked ? (
        <p className={page.muted}>{blocked}</p>
      ) : accepted ? (
        <p className={page.muted}>
          You accepted this contract. Need something changed? Ask the brand in Chat.
        </p>
      ) : (
        <>
          <p className={page.muted}>
            {flagged
              ? "This contract has red-flag clauses (listed below). Ask the brand to change them, or accept anyway."
              : contract.creator_status === "ongoing"
                ? "You asked for changes. Accept this version, or ask again."
                : "Read the clauses below, then accept the contract or say what should change."}
          </p>
          {asking ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label htmlFor="change-note" className={page.muted}>
                What should change?
              </label>
              <textarea
                id="change-note"
                className="field"
                rows={4}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Limit usage rights to 6 months and cap revisions at two rounds."
              />
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-row"
                  disabled={busy || !note.trim()}
                  onClick={() => decide("request_changes")}
                >
                  <MessageSquareWarning size={14} /> {busy ? "Sending…" : "Send to brand"}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={busy}
                  onClick={() => setAsking(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-row"
                disabled={busy}
                onClick={() => decide("accept")}
              >
                <Check size={14} />{" "}
                {busy ? "Accepting…" : flagged ? "Accept anyway" : "Accept contract"}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-row"
                disabled={busy}
                onClick={() => setAsking(true)}
              >
                <MessageSquareWarning size={14} /> Request changes
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
