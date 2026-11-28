"use client";

import { useParams } from "next/navigation";
import { useWorkspace } from "@/features/workspaces";
import { ClauseReview } from "./components/ClauseReview";
import { CreatorDecision } from "./components/CreatorDecision";

/** The clause review inside the creator workspace, with the creator's accept / request-changes panel. */
export default function WorkspaceClauseReviewPage() {
  const { id } = useParams<{ id: string }>();
  const { base } = useWorkspace();
  return (
    <ClauseReview
      id={id}
      backHref={`${base}/contracts`}
      renderActions={(contract, update) => (
        <CreatorDecision contract={contract} onChange={update} />
      )}
    />
  );
}
