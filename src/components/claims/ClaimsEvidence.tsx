import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/atoms/card";
import {
  api,
  ApiError,
  type ApiClaim,
  type ApiClaimCorrection,
  type ApiClaimEvidenceResponse,
  type ApiHumanClaimReview,
} from "@/services/api";

type Props = {
  caseId: number;
  claims: ApiClaim[];
  onRefresh: () => Promise<void>;
};

type Details = {
  evidence: ApiClaimEvidenceResponse;
  review: ApiHumanClaimReview | null;
  history: ApiClaimCorrection[];
};

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Unable to complete the request.";
}

function ClaimItem({
  caseId,
  claim,
  expanded,
  onToggle,
  onRefresh,
}: {
  caseId: number;
  claim: ApiClaim;
  expanded: boolean;
  onToggle: () => void;
  onRefresh: () => Promise<void>;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(claim.claim_text);
  const [showHistory, setShowHistory] = useState(false);
  const [reviewStatus, setReviewStatus] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [reload, setReload] = useState(0);

  const mounted = useRef(false);
  const operation = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!expanded) {
      setDetails(null);
      setLoading(false);
      return;
    }

    let active = true;

    setLoading(true);
    setDetails(null);
    setReviewStatus("");
    setReviewNote("");

    Promise.all([
      api.claimEvidence(claim.id),
      api.getClaimReview(claim.id),
      api.claimCorrections(claim.id),
    ])
      .then(([evidence, review, history]) => {
        if (!active) return;

        if (
          evidence.claim_id !== claim.id ||
          evidence.revision !== claim.revision ||
          evidence.claim_text !== claim.claim_text ||
          evidence.evidence.some(
            (item) => item.claim_revision !== claim.revision
          ) ||
          (
            review !== null &&
            (
              review.claim_id !== claim.id ||
              review.claim_revision !== claim.revision
            )
          ) ||
          history.some(
            (item) =>
              item.claim_id !== claim.id ||
              item.corrected_revision > claim.revision
          )
        ) {
          throw new Error(
            "Claim revision changed. Refresh the claim before continuing."
          );
        }

        setDetails({ evidence, review, history });
        setReviewStatus(review?.review_status ?? "");
        setReviewNote(review?.reviewer_note ?? "");
      })
      .catch((failure) => {
        if (active) {
          setError(errorMessage(failure));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [
    expanded,
    claim.id,
    claim.revision,
    claim.claim_text,
    reload,
  ]);

  const runMutation = async (
    action: () => Promise<unknown>,
    success: string,
    invalidateDetails: boolean
  ) => {
    if (
      operation.current ||
      refreshRequired ||
      !mounted.current
    ) return;

    operation.current = true;
    setBusy(true);
    setError("");
    setNotice("");

    if (invalidateDetails) {
      setDetails(null);
    }

    let saved = false;

    try {
      await action();
      saved = true;

      if (mounted.current) {
        setEditing(false);
        setNotice(success);
      }

      if (!mounted.current) return;

      await onRefresh();

      if (mounted.current) {
        setRefreshRequired(false);
        setReload((value) => value + 1);
      }
    } catch (failure) {
      if (mounted.current) {
        if (
          saved ||
          (failure instanceof ApiError && failure.status === 409)
        ) {
          setRefreshRequired(true);
          setDetails(null);
        }

        setError(
          saved
            ? "Change saved, but refresh failed. Refresh before continuing."
            : errorMessage(failure)
        );
      }

      if (
        failure instanceof ApiError &&
        failure.status === 409
      ) {
        if (mounted.current) {
          setDetails(null);
          setEditing(false);
        }

        try {
          if (!mounted.current) return;

          await onRefresh();

          if (mounted.current) {
            setRefreshRequired(false);
            setReload((value) => value + 1);
          }
        } catch {
          // Keep the original conflict message visible.
        }
      }
    } finally {
      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  };

  const refreshClaim = async () => {
    if (operation.current || !mounted.current) return;

    operation.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    setDetails(null);

    try {
      await onRefresh();

      if (mounted.current) {
        setRefreshRequired(false);
        setReload((value) => value + 1);
        setNotice("Claim refreshed.");
      }
    } catch (failure) {
      if (mounted.current) {
        setRefreshRequired(true);
        setError(errorMessage(failure));
      }
    } finally {
      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  };

  const saveCorrection = () => {
    const corrected = draft.trim();

    if (
      !corrected ||
      corrected === claim.claim_text ||
      corrected.length > 10000
    ) {
      setError("Enter valid, changed claim text.");
      return;
    }

    void runMutation(
      () =>
        api.correctClaim(claim.id, {
          field_name: "claim_text",
          corrected_value: corrected,
          expected_revision: claim.revision,
        }),
      "Claim corrected. Previous evidence and reviews are preserved as history.",
      true
    );
  };

  const reverify = () => {
    void runMutation(
      () =>
        api.reverifyClaim(
          claim.id,
          claim.revision
        ),
      "Verification completed for the requested revision.",
      true
    );
  };

  const saveReview = () => {
    if (refreshRequired || !reviewStatus || !details) return;

    void runMutation(
      () =>
        api.createClaimReview(claim.id, {
          expected_revision: claim.revision,
          review_status: reviewStatus,
          reviewer_note: reviewNote || undefined,
        }),
      "Human review saved.",
      false
    );
  };

  return (
    <div
      className="rounded-md border p-4 space-y-3"
      data-testid={`claim-${claim.id}`}
    >
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-md border px-2 py-1">
          Claim #{claim.id}
        </span>

        <span
          className="rounded-md border px-2 py-1"
          data-testid="claim-revision"
        >
          Revision {claim.revision}
        </span>

        <span
          className="rounded-md border px-2 py-1 font-medium"
          data-testid="claim-status"
        >
          {claim.status ?? "Awaiting verification"}
        </span>

        {claim.confidence !== null && (
          <span className="rounded-md border px-2 py-1">
            Confidence: {Math.round(claim.confidence * 100)}%
          </span>
        )}
      </div>

      <p
        className="whitespace-pre-wrap break-words text-sm font-medium"
        data-testid="claim-text"
      >
        {claim.claim_text}
      </p>

      {claim.reason && (
        <p className="text-sm text-muted-foreground">
          {claim.reason}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={onToggle}
          data-testid="claim-toggle-evidence"
        >
          {expanded ? "Hide Evidence" : "View Evidence"}
        </Button>

        <Button
          variant="outline"
          size="sm"
          disabled={busy || refreshRequired}
          data-testid="claim-edit"
          onClick={() => {
            setDraft(claim.claim_text);
            setEditing(true);
            setError("");
          }}
        >
          Edit Claim
        </Button>

        <Button
          variant="outline"
          size="sm"
          disabled={busy || editing || refreshRequired}
          data-testid="claim-reverify"
          onClick={reverify}
        >
          {busy ? "Processing..." : "Re-verify Claim"}
        </Button>
      </div>

      {editing && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3">
          <label
            htmlFor={`claim-edit-${claim.id}`}
            className="text-sm font-medium"
          >
            Correct claim text
          </label>

          <textarea
            id={`claim-edit-${claim.id}`}
            data-testid="claim-edit-text"
            className="min-h-28 w-full rounded-md border bg-background p-3 text-sm"
            value={draft}
            maxLength={10000}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
          />

          <p className="text-xs text-muted-foreground">
            Saving creates a new revision and invalidates the previous
            verification result. Historical records are retained.
          </p>

          <div className="flex gap-2">
            <Button
              size="sm"
              data-testid="claim-save"
              disabled={
                busy ||
                refreshRequired ||
                !draft.trim() ||
                draft.trim() === claim.claim_text
              }
              onClick={saveCorrection}
            >
              Save Claim
            </Button>

            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-300 p-3 text-sm text-red-700"
        >
          {error}

          <Button
            variant="outline"
            size="sm"
            className="ml-2"
            disabled={busy}
            onClick={() => void refreshClaim()}
          >
            Refresh Claim
          </Button>
        </div>
      )}

      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}

      {expanded && (
        <div className="space-y-4 border-t pt-4">
          {loading && (
            <p className="text-sm">Loading evidence...</p>
          )}

          {details && (
            <>
              <h3 className="text-sm font-semibold">
                Evidence for Revision {claim.revision}
              </h3>

              {details.evidence.evidence.length === 0 && (
                <p
                  data-testid="claim-no-evidence"
                  className="text-sm text-muted-foreground"
                >
                  No evidence mapped to this revision.
                </p>
              )}

              {details.evidence.evidence.map((item) => (
                <div
                  key={item.id}
                  className="space-y-3 rounded-md border p-3"
                  data-testid="claim-evidence-item"
                >
                  <div className="text-sm font-medium">
                    {item.document_name}
                  </div>

                  <div className="text-xs text-muted-foreground">
                    Page {item.page_number} | Chunk {item.chunk_index}
                    {item.relevance_score !== null &&
                      ` | ${Math.round(item.relevance_score * 100)}% relevance`}
                    {item.evidence_type &&
                      ` | ${item.evidence_type}`}
                  </div>

                  <p className="whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm">
                    {item.text}
                  </p>

                  <Link
                    className="inline-flex rounded-md border px-3 py-2 text-sm hover:bg-muted"
                    to={`/cases/${caseId}/documents/${item.document_id}/pages/${item.page_number}?highlight=${encodeURIComponent(item.text)}`}
                  >
                    Open Source Page
                  </Link>
                </div>
              ))}

              <Button
                variant="outline"
                size="sm"
                data-testid="claim-history-toggle"
                onClick={() => setShowHistory((value) => !value)}
              >
                {showHistory ? "Hide" : "Show"} Correction History
                {" "}({details.history.length})
              </Button>

              {showHistory && (
                <div
                  className="space-y-3"
                  data-testid="claim-history"
                >
                  {details.history.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      No manual corrections recorded.
                    </p>
                  )}

                  {details.history.map((audit) => (
                    <div
                      key={audit.id}
                      className="space-y-2 rounded-md border p-3 text-sm"
                    >
                      <p className="font-medium">
                        Revision {audit.original_revision}
                        {" to "}
                        {audit.corrected_revision}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        Original claim
                      </p>

                      <p className="whitespace-pre-wrap break-words">
                        {audit.original_value}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        Corrected claim
                      </p>

                      <p className="whitespace-pre-wrap break-words">
                        {audit.corrected_value}
                      </p>

                      <p className="text-xs text-muted-foreground">
                        Previous status: {audit.previous_status ?? "Unverified"}
                      </p>

                      {audit.previous_confidence !== null && (
                        <p className="text-xs text-muted-foreground">
                          Previous confidence:{" "}
                          {Math.round(audit.previous_confidence * 100)}%
                        </p>
                      )}

                      {audit.previous_reason && (
                        <p className="whitespace-pre-wrap text-xs">
                          Previous reason: {audit.previous_reason}
                        </p>
                      )}

                      <p className="text-xs text-muted-foreground">
                        Corrected by user {audit.corrected_by ?? "Unavailable"}
                        {" | "}
                        {new Date(audit.corrected_at).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3 border-t pt-4">
                <h3 className="text-sm font-semibold">
                  Human Review
                </h3>

                <p className="text-xs text-muted-foreground">
                  Review applies to revision {claim.revision} only.
                </p>

                {details.review && (
                  <p
                    className="text-sm"
                    data-testid="claim-current-review"
                  >
                    Current review: {details.review.review_status}
                  </p>
                )}

                <label
                  htmlFor={`review-status-${claim.id}`}
                  className="text-sm font-medium"
                >
                  Review Status
                </label>

                <select
                  id={`review-status-${claim.id}`}
                  data-testid="claim-review-status"
                  value={reviewStatus}
                  disabled={busy}
                  className="w-full rounded-md border bg-background p-2 text-sm"
                  onChange={(event) =>
                    setReviewStatus(event.target.value)
                  }
                >
                  <option value="">Select review status</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="NEEDS_REVIEW">Needs Review</option>
                </select>

                <label
                  htmlFor={`review-note-${claim.id}`}
                  className="text-sm font-medium"
                >
                  Reviewer Note
                </label>

                <textarea
                  id={`review-note-${claim.id}`}
                  data-testid="claim-review-note"
                  value={reviewNote}
                  disabled={busy}
                  className="min-h-24 w-full rounded-md border bg-background p-3 text-sm"
                  placeholder="Add a note about your review..."
                  onChange={(event) =>
                    setReviewNote(event.target.value)
                  }
                />

                <Button
                  disabled={busy || !reviewStatus}
                  data-testid="claim-review-save"
                  onClick={saveReview}
                >
                  Save Human Review
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ClaimsEvidence({
  caseId,
  claims,
  onRefresh,
}: Props) {
  const [selected, setSelected] = useState<number | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Claims &amp; Evidence</CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        {claims.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No extracted claims available for this case.
          </p>
        )}

        {claims.map((claim) => (
          <ClaimItem
            key={`${caseId}-${claim.id}-${claim.revision}`}
            caseId={caseId}
            claim={claim}
            expanded={selected === claim.id}
            onToggle={() =>
              setSelected((current) =>
                current === claim.id ? null : claim.id
              )
            }
            onRefresh={onRefresh}
          />
        ))}
      </CardContent>
    </Card>
  );
}