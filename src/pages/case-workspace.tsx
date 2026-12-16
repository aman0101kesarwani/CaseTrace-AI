import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  FileText,
  Upload,
  Loader2,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/atoms/button";
import { Input } from "@/atoms/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/atoms/dialog";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/atoms/card";
import {
  api,
  ApiCase,
  ApiClaim,
  ApiDocument,
  ApiEvent,
  ApiGraph,
  ApiRagResponse,
  ApiContradictionResponse,
  ApiContradictionHistoryItem,
  ApiCaseSummary
} from "@/services/api";
import { KnowledgeGraph } from "@/components/knowledge-graph/KnowledgeGraph";

import { ExtractedDates } from "@/components/extracted-dates/ExtractedDates";

import { DocumentClassification } from "@/components/documents/DocumentClassification";

import { ClaimsEvidence } from "@/components/claims/ClaimsEvidence";
import { CorrectionHistory } from "@/components/correction-history/CorrectionHistory";

export const CaseWorkspace = () => {
  const { id } = useParams();
  const caseId = Number(id);

  return (
    <CaseWorkspaceContent
      key={`workspace-${caseId}`}
      caseId={caseId}
    />
  );
};

const CaseWorkspaceContent = ({
  caseId,
}: {
  caseId: number;
}) => {

  const [caseData, setCaseData] = useState<ApiCase | null>(null);
  const [caseSummary, setCaseSummary] = useState<ApiCaseSummary | null>(null);
  const [documents, setDocuments] = useState<ApiDocument[]>([]);
  const [events, setEvents] = useState<ApiEvent[]>([]);
  const [editingEvent, setEditingEvent] =
    useState<ApiEvent | null>(null);
  const [eventCorrectionLoading, setEventCorrectionLoading] =
    useState(false);
  const [claims, setClaims] = useState<ApiClaim[]>([]);
  const [graph, setGraph] = useState<ApiGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [ragQuestion, setRagQuestion] = useState("");
  const [ragResponse, setRagResponse] =
    useState<ApiRagResponse | null>(null);
  const [ragLoading, setRagLoading] = useState(false);
  const [ragError, setRagError] = useState<string | null>(null);

  const [contradictionClaimA, setContradictionClaimA] =
    useState("");
  const [contradictionClaimB, setContradictionClaimB] =
    useState("");
  const [contradictionResponse, setContradictionResponse] =
    useState<ApiContradictionResponse | null>(null);
  const [contradictionLoading, setContradictionLoading] =
    useState(false);
  const [contradictionError, setContradictionError] =
    useState<string | null>(null);
  const [contradictionHistory, setContradictionHistory] =
    useState<ApiContradictionHistoryItem[]>([]);

  const load = async () => {
    try {
      setLoading(true);
      setError(null);

      const [
        c,
        summary,
        docs,
        caseEvents,
        caseClaims,
        caseGraph,
        caseContradictions,
      ] = await Promise.all([
        api.getCase(caseId),
        api.getCaseSummary(caseId),
        api.documents(caseId),
        api.events(caseId),
        api.claims(caseId),
        api.graph(caseId),
        api.getContradictionHistory(caseId),
      ]);

      setCaseData(c);
      setCaseSummary(summary);
      setDocuments(docs);
      setEvents(caseEvents);
      setClaims(caseClaims.claims);
      setGraph(caseGraph);
      setContradictionHistory(caseContradictions);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to load case"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (Number.isFinite(caseId)) {
      load();
    }
  }, [caseId]);

  const refreshGeneration = useRef(0);
  const workspaceMounted = useRef(false);

  useEffect(() => {
    workspaceMounted.current = true;

    return () => {
      workspaceMounted.current = false;
      refreshGeneration.current += 1;
    };
  }, [caseId]);

  const refreshClaimsAndGraph = async () => {
    if (!workspaceMounted.current) return;

    const generation = ++refreshGeneration.current;

    try {
      const [updatedClaims, updatedGraph] = await Promise.all([
        api.claims(caseId),
        api.graph(caseId),
      ]);

      if (!workspaceMounted.current) {
        return;
      }

      if (generation !== refreshGeneration.current) {
        throw new Error(
          "Refresh was superseded. Refresh again before continuing."
        );
      }

      setClaims(updatedClaims.claims);
      setGraph(updatedGraph);
    } catch (failure) {
      if (
        workspaceMounted.current &&
        generation === refreshGeneration.current
      ) {
        setGraph(null);
      }

      throw failure;
    }
  };

  const handleRagAsk = async () => {
    const question = ragQuestion.trim();

    if (!question) {
      return;
    }

    try {
      setRagLoading(true);
      setRagError(null);
      setRagResponse(null);

      const response = await api.ragAsk(
        caseId,
        question,
        5
      );

      if (!workspaceMounted.current) return;

      setRagResponse(response);

      try {
        await refreshClaimsAndGraph();
      } catch {
        if (workspaceMounted.current) {
          setRagError(
            "Answer generated, but claims or graph refresh failed."
          );
        }
      }
    } catch (e) {
      setRagError(
        e instanceof Error
          ? e.message
          : "Unable to generate an answer"
      );
    } finally {
      setRagLoading(false);
    }
  };

  const handleContradictionCheck = async () => {
    const claimA = contradictionClaimA.trim();
    const claimB = contradictionClaimB.trim();

    if (!claimA || !claimB) {
      return;
    }

    try {
      setContradictionLoading(true);
      setContradictionError(null);
      setContradictionResponse(null);

      const response = await api.detectContradiction(
        caseId,
        claimA,
        claimB
      );

      setContradictionResponse(response);

      const updatedHistory = await api.getContradictionHistory(caseId);
      setContradictionHistory(updatedHistory);
    } catch (e) {
      setContradictionError(
        e instanceof Error
          ? e.message
          : "Unable to detect contradiction"
      );
    } finally {
      setContradictionLoading(false);
    }
  };


  const handleUpload = async (file?: File) => {
    if (!file) return;

    try {
      setUploading(true);
      await api.uploadDocument(caseId, file);
      await load();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Upload failed"
      );
    } finally {
      setUploading(false);
    }
  };
  const handleEventCorrection = async () => {
    if (!editingEvent) {
      return;
    }

    try {
      setEventCorrectionLoading(true);
      setError(null);

      const originalEvent = events.find(
        (event) => event.id === editingEvent.id
      );

      if (!originalEvent) {
        throw new Error("Original event not found");
      }

      const corrections: {
        field_name: string;
        corrected_value: string | null;
      }[] = [];

      const correctedDate = editingEvent.event_date || null;
      const correctedType = editingEvent.event_type?.trim() || null;
      const correctedDescription = editingEvent.description.trim();

      if (!correctedDescription) {
        throw new Error("Event description cannot be empty.");
      }

      if (correctedType && correctedType.length > 100) {
        throw new Error("Event type cannot exceed 100 characters.");
      }

      if (correctedDate !== originalEvent.event_date) {
        corrections.push({
          field_name: "event_date",
          corrected_value: correctedDate,
        });
      }

      if (correctedType !== originalEvent.event_type) {
        corrections.push({
          field_name: "event_type",
          corrected_value: correctedType,
        });
      }

      if (correctedDescription !== originalEvent.description) {
        corrections.push({
          field_name: "description",
          corrected_value: correctedDescription,
        });
      }

      if (corrections.length > 0) {
        await api.correctEventBatch(
          editingEvent.id,
          corrections
        );
      }

      setEditingEvent(null);
      await load();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Failed to correct event"
      );
    } finally {
      setEventCorrectionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center gap-2">
        <Loader2 className="animate-spin" />
        Loading case...
      </div>
    );
  }

  if (!caseData) {
    return (
      <div className="p-8">
        {error || "Case not found"}
      </div>
    );
  }

  return (
    <div className="p-8 space-y-6">
      <Link to="/cases">
        <Button variant="ghost">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to Cases
        </Button>
      </Link>

      <div>
        <h1 className="text-3xl font-semibold">
          {caseData.title}
        </h1>

        <p className="text-muted-foreground">
          {caseData.case_number ||
            `Case #${caseData.id}`}{" "}
          •{" "}
          {caseData.jurisdiction ||
            "No jurisdiction"}
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Status</CardTitle>
          </CardHeader>
          <CardContent>
            {caseSummary?.status ?? caseData.status}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Documents</CardTitle>
          </CardHeader>
          <CardContent>
            {caseSummary?.statistics.documents ?? 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Pages</CardTitle>
          </CardHeader>
          <CardContent>
            {caseSummary?.statistics.pages ?? 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">AI Entities</CardTitle>
          </CardHeader>
          <CardContent>
            {caseSummary?.statistics.entities ?? 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Timeline Events</CardTitle>
          </CardHeader>
          <CardContent>
            {caseSummary?.statistics.events ?? 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Claims</CardTitle>
          </CardHeader>
          <CardContent>
            {caseSummary?.statistics.claims ?? 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Contradictions</CardTitle>
          </CardHeader>
          <CardContent>
            {caseSummary?.statistics.contradictions ?? 0}
          </CardContent>
        </Card>
      </div>
      <div className="flex justify-end">
        <a
          href="#case-correction-history"
          className="text-sm font-medium underline"
          data-testid="open-correction-history"
        >
          View Correction History
        </a>
      </div>

      <CorrectionHistory
        key={`correction-history-${caseId}`}
        caseId={caseId}
      />

      {/* Case QA */}
      <Card>
        <CardHeader>
          <CardTitle>Case QA</CardTitle>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={ragQuestion}
              onChange={(e) => setRagQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleRagAsk();
                }
              }}
              placeholder="Ask a question about this case..."
              className="flex-1 rounded-md border px-3 py-2 text-sm"
              disabled={ragLoading}
            />

            <Button
              onClick={handleRagAsk}
              disabled={ragLoading || !ragQuestion.trim()}
            >
              {ragLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Asking...
                </>
              ) : (
                "Ask"
              )}
            </Button>
          </div>

          {ragError && (
            <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm">
              {ragError}
            </div>
          )}

          {ragResponse && (
            <div className="space-y-4">
              <div className="rounded-md bg-muted p-4">
                <p className="text-sm font-medium">Answer</p>
                <p className="mt-2 text-sm whitespace-pre-wrap">
                  {ragResponse.answer}
                </p>
              </div>
              <div>
                <p className="text-sm font-medium">
                  Extracted Claims
                </p>

                {ragResponse.claims.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    No factual claims were extracted from the answer.
                  </p>
                ) : (
                  <div className="mt-2 space-y-3">
                    {ragResponse.verifications.map(
                      (verification, index) => (
                        <div
                          key={`${verification.claim}-${index}`}
                          className="rounded-md border p-3 text-sm"
                        >
                          <div>
                            <span className="font-medium">
                              Claim {index + 1}:
                            </span>{" "}
                            {verification.claim}
                          </div>

                          <div className="mt-2 flex flex-wrap gap-2">
                            <span className="rounded-md border px-2 py-1 text-xs font-medium">
                              {verification.status}
                            </span>

                            <span className="rounded-md border px-2 py-1 text-xs">
                              Confidence:{" "}
                              {(verification.confidence * 100).toFixed(1)}%
                            </span>
                          </div>

                          <p className="mt-2 text-sm text-muted-foreground">
                            {verification.reason}
                          </p>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              <div>
                <p className="text-sm font-medium">
                  Retrieved Evidence
                </p>

                <div className="mt-2 space-y-3">
                  {ragResponse.sources.map((source, index) => (
                    <div
                      key={`${source.document_id}-${source.page_id}-${source.chunk_index}-${index}`}
                      className="rounded-md border p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-medium">
                          Document {source.document_id} • Page{" "}
                          {source.page_number} • Chunk{" "}
                          {source.chunk_index}
                        </div>

                        <span className="text-xs text-muted-foreground">
                          Rerank:{" "}
                          {source.rerank_score.toFixed(4)}
                        </span>
                      </div>

                      <p className="text-sm whitespace-pre-wrap">
                        {source.text}
                      </p>

                      <Link
                        to={`/cases/${caseId}/documents/${source.document_id}/pages/${source.page_number}?highlight=${encodeURIComponent(
                          source.text
                        )}`}
                      >
                        <Button
                          variant="outline"
                          size="sm"
                        >
                          <ExternalLink className="mr-2 h-4 w-4" />
                          Open Source Page
                        </Button>
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      {/* Contradiction Detection */}
      <Card>
        <CardHeader>
          <CardTitle>Contradiction Detection</CardTitle>
        </CardHeader>

        <CardContent>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">
                Claim A
              </label>
              <textarea
                value={contradictionClaimA}
                onChange={(e) =>
                  setContradictionClaimA(e.target.value)
                }
                placeholder="Enter the first claim..."
                className="mt-2 min-h-24 w-full rounded-md border px-3 py-2 text-sm"
                disabled={contradictionLoading}
              />
            </div>

            <div>
              <label className="text-sm font-medium">
                Claim B
              </label>
              <textarea
                value={contradictionClaimB}
                onChange={(e) =>
                  setContradictionClaimB(e.target.value)
                }
                placeholder="Enter the second claim..."
                className="mt-2 min-h-24 w-full rounded-md border px-3 py-2 text-sm"
                disabled={contradictionLoading}
              />
            </div>

            <Button
              onClick={handleContradictionCheck}
              disabled={
                contradictionLoading ||
                !contradictionClaimA.trim() ||
                !contradictionClaimB.trim()
              }
            >
              {contradictionLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Checking...
                </>
              ) : (
                "Check Contradiction"
              )}
            </Button>

            {contradictionError && (
              <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm">
                {contradictionError}
              </div>
            )}

            {contradictionResponse && (
              <div className="space-y-3 rounded-md border p-4">
                <div className="flex flex-wrap gap-2">
                  <span className="rounded-md border px-2 py-1 text-xs font-medium">
                    {contradictionResponse.status}
                  </span>

                  <span className="rounded-md border px-2 py-1 text-xs">
                    Confidence:{" "}
                    {Math.round(
                      contradictionResponse.confidence * 100
                    )}
                    %
                  </span>
                </div>

                <div>
                  <p className="text-sm font-medium">
                    Reason
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {contradictionResponse.reason}
                  </p>
                </div>

                <div>
                  <p className="text-sm font-medium">
                    Evidence Sources
                  </p>

                  {contradictionResponse.sources.length === 0 ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      No supporting evidence was retrieved.
                    </p>
                  ) : (
                    <div className="mt-2 space-y-3">
                      {contradictionResponse.sources.map(
                        (source, index) => (
                          <div
                            key={`${source.document_id}-${source.page_id}-${source.chunk_index}-${index}`}
                            className="rounded-md border p-3"
                          >
                            <p className="text-xs font-medium">
                              Document {source.document_id} • Page{" "}
                              {source.page_id} • Chunk{" "}
                              {source.chunk_index}
                            </p>

                            <p className="mt-2 text-sm whitespace-pre-wrap">
                              {source.text}
                            </p>

                            <p className="mt-2 text-xs text-muted-foreground">
                              Similarity:{" "}
                              {source.similarity.toFixed(4)}
                            </p>

                            <Link
                              to={`/cases/${caseId}/documents/${source.document_id}/pages/${source.page_number}?highlight=${encodeURIComponent(
                                source.text
                              )}`}
                              className="mt-2 inline-block text-sm underline"
                            >
                              Open Source Page
                            </Link>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="border-t pt-4">
              <p className="text-sm font-medium">
                Contradiction History
              </p>

              {contradictionHistory.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  No contradiction checks have been recorded for this case.
                </p>
              ) : (
                <div className="mt-3 space-y-3">
                  {contradictionHistory.map((contradiction) => (
                    <div
                      key={contradiction.id}
                      className="rounded-md border p-4 space-y-3"
                    >
                      <div className="flex flex-wrap gap-2">
                        <span className="rounded-md border px-2 py-1 text-xs font-medium">
                          {contradiction.status}
                        </span>

                        {contradiction.confidence !== null && (
                          <span className="rounded-md border px-2 py-1 text-xs">
                            Confidence:{" "}
                            {Math.round(
                              contradiction.confidence * 100
                            )}
                            %
                          </span>
                        )}

                        <span className="text-xs text-muted-foreground">
                          {new Date(
                            contradiction.created_at
                          ).toLocaleString()}
                        </span>
                      </div>

                      <div>
                        <p className="text-xs font-medium">
                          Claim A
                        </p>
                        <p className="mt-1 text-sm">
                          {contradiction.claim_a}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs font-medium">
                          Claim B
                        </p>
                        <p className="mt-1 text-sm">
                          {contradiction.claim_b}
                        </p>
                      </div>

                      {contradiction.reason && (
                        <div>
                          <p className="text-xs font-medium">
                            Reason
                          </p>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {contradiction.reason}
                          </p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Knowledge Graph */}
      <Card id="case-knowledge-graph" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>
            Knowledge Graph
          </CardTitle>
        </CardHeader>

        <CardContent>
          <KnowledgeGraph
            key={`graph-${caseId}`}
            graph={graph}
            onRefresh={async () => {
              const refreshed = await api.graph(caseId);
              setGraph((current) =>
                current?.case_id === caseId
                  ? refreshed
                  : current
              );
            }}
          />
        </CardContent>
      </Card>

      {/* Claims & Evidence */}
      <div id="case-claims" className="scroll-mt-6">
        <ClaimsEvidence
          key={`claims-${caseId}`}
          caseId={caseId}
          claims={claims}
          onRefresh={refreshClaimsAndGraph}
        />
      </div>

      {/* Case Timeline */}
      <Card id="case-timeline" className="scroll-mt-6">
        <CardHeader>
          <CardTitle>
            Case Timeline
          </CardTitle>
        </CardHeader>

        <CardContent>
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No timeline events have been
              extracted yet.
            </p>
          ) : (
            <div className="space-y-6">
              {events.map((event) => (
                <div
                  key={event.id}
                  className="relative border-l-2 pl-6"
                >
                  <div className="absolute -left-[7px] top-1 h-3 w-3 rounded-full bg-primary" />

                  <div className="space-y-1">
                    <div className="font-semibold">
                      {event.event_date
                        ? new Date(
                          event.event_date
                        ).toLocaleDateString()
                        : "Date unavailable"}
                    </div>

                    <div className="font-medium">
                      {event.event_type ||
                        "Case Event"}
                    </div>

                    <p className="text-sm text-muted-foreground">
                      {event.description}
                    </p>

                    <p className="text-xs text-muted-foreground">
                      Source: Document{" "}
                      {event.document_id} • Page{" "}
                      {event.page_number}
                    </p>

                    {event.confidence !== null && (
                      <p className="text-xs text-muted-foreground">
                        Confidence:{" "}
                        {Math.round(
                          event.confidence * 100
                        )}
                        %
                      </p>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditingEvent(event)}
                    >
                      Edit Event
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog
        open={editingEvent !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingEvent(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Edit Event
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-2">
            <label className="text-sm font-medium">
              Event Date
            </label>

            <Input
              type="date"
              value={editingEvent?.event_date ?? ""}
              onChange={(e) => {
                if (editingEvent) {
                  setEditingEvent({
                    ...editingEvent,
                    event_date: e.target.value,
                  });
                }
              }}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">
              Event Type
            </label>

            <Input
              value={editingEvent?.event_type ?? ""}
              onChange={(e) => {
                if (editingEvent) {
                  setEditingEvent({
                    ...editingEvent,
                    event_type: e.target.value,
                  });
                }
              }}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">
              Description
            </label>

            <textarea
              value={editingEvent?.description ?? ""}
              onChange={(e) => {
                if (editingEvent) {
                  setEditingEvent({
                    ...editingEvent,
                    description: e.target.value,
                  });
                }
              }}
              className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>

          <Button
            onClick={handleEventCorrection}
            disabled={eventCorrectionLoading}
          >
            {eventCorrectionLoading
              ? "Saving..."
              : "Save Event"}
          </Button>
        </DialogContent>
      </Dialog>

      <div id="case-extracted-dates" className="scroll-mt-6">
        <ExtractedDates
          key={`dates-${caseId}`}
          caseId={caseId}
          documents={documents}
        />
      </div>

      {/* Case Documents */}
      <Card id="case-documents" className="scroll-mt-6">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>
            Case Documents
          </CardTitle>

          <label className="cursor-pointer">
            <input
              type="file"
              className="hidden"
              accept=".pdf,.docx,.txt,.jpg,.jpeg,.png"
              onChange={(e) =>
                handleUpload(
                  e.target.files?.[0]
                )
              }
            />

            <Button
              asChild
              disabled={uploading}
            >
              <span>
                <Upload className="mr-2 h-4 w-4" />

                {uploading
                  ? "Processing..."
                  : "Upload Document"}
              </span>
            </Button>
          </label>
        </CardHeader>

        <CardContent>
          {documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Upload your first case document.
              PDF page extraction is enabled
              in Build 02.
            </p>
          ) : (
            <div className="space-y-2">
              {documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between rounded-md border p-3"
                >
                  <div className="flex items-center gap-3">
                    <FileText className="h-5 w-5" />

                    <div>
                      <div className="font-medium">
                        {doc.file_name}
                      </div>

                      <div className="text-xs text-muted-foreground">
                        {doc.processing_status}
                      </div>

                      <DocumentClassification
                        key={`${caseId}-${doc.id}`}
                        document={doc}
                        onCorrected={(documentId, classification) => {
                          setDocuments((previous) =>
                            previous.map((item) =>
                              item.id === documentId &&
                              item.case_id === caseId
                                ? {
                                    ...item,
                                    document_type: classification,
                                  }
                                : item
                            )
                          );
                        }}
                      />
                    </div>
                  </div>

                  <span className="text-xs text-muted-foreground">
                    {new Date(
                      doc.created_at
                    ).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};