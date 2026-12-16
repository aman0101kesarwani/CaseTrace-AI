import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  History,
  RefreshCw,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from "lucide-react";

import { Button } from "@/atoms/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/atoms/card";

import {
  api,
  type ApiCorrectionHistoryItem,
  type ApiCorrectionHistoryResponse,
  type CorrectionResourceType,
  type CorrectionHistoryOrder,
} from "@/services/api";

const RESOURCE_LABELS: Record<CorrectionResourceType, string> = {
  entity: "Entity",
  event: "Event",
  date: "Extracted date",
  document: "Document classification",
  relationship: "Relationship",
  claim: "Extracted claim",
};

const RESOURCE_FIELDS: Record<CorrectionResourceType, string[]> = {
  entity: ["name", "entity_type", "description"],
  event: ["event_date", "event_type", "description"],
  date: ["normalized_date"],
  document: ["document_type"],
  relationship: ["relationship_type", "description"],
  claim: ["claim_text"],
};

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  entity_type: "Entity type",
  description: "Description",
  event_date: "Event date",
  event_type: "Event type",
  normalized_date: "Normalized date",
  document_type: "Document classification",
  relationship_type: "Relationship type",
  claim_text: "Claim text",
};

const ALL_FIELDS = Array.from(
  new Set(Object.values(RESOURCE_FIELDS).flat())
).sort();

const selectClass =
  "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm";

function positiveInteger(value: number | null): value is number {
  return value !== null &&
    Number.isSafeInteger(value) &&
    value > 0;
}

function formatTimestamp(value: string): string {
  // Preserve the backend timestamp when its timezone is unspecified.
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    return value.replace("T", " ") + " (server time)";
  }

  return date.toLocaleString();
}

function AuditValue({
  value,
  label,
  testId,
}: {
  value: string | null;
  label: string;
  testId: string;
}) {
  return (
    <div className="min-w-0 rounded-md border bg-muted/30 p-3">
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        {label}
      </p>
      <div
        data-testid={testId}
        className="whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]"
      >
        {value === null ? (
          <span className="italic text-muted-foreground">
            Not set (null)
          </span>
        ) : value === "" ? (
          <span className="italic text-muted-foreground">
            Empty string
          </span>
        ) : (
          value
        )}
      </div>
    </div>
  );
}

function CorrectionRecord({
  item,
  caseId,
}: {
  item: ApiCorrectionHistoryItem;
  caseId: number;
}) {
  const sourcePageAvailable =
    positiveInteger(item.document_id) &&
    positiveInteger(item.page_number);

  return (
    <article
      data-testid="correction-history-record"
      data-resource-type={item.resource_type}
      data-correction-id={item.correction_id}
      data-resource-id={item.resource_id}
      className="min-w-0 space-y-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border px-2 py-1 text-xs font-medium">
              {RESOURCE_LABELS[item.resource_type]}
            </span>

            <span className="text-xs text-muted-foreground">
              Resource #{item.resource_id}
            </span>

            {item.is_unchanged && (
              <span
                data-testid="correction-history-unchanged"
                className="rounded-md bg-muted px-2 py-1 text-xs"
              >
                Historical unchanged value
              </span>
            )}
          </div>

          <p className="mt-2 break-words text-sm font-semibold">
            {item.resource_label}
          </p>

          <p className="text-xs text-muted-foreground">
            Current resource label
          </p>
        </div>

        <time
          dateTime={item.corrected_at}
          className="text-xs text-muted-foreground"
          title={item.corrected_at}
        >
          {formatTimestamp(item.corrected_at)}
        </time>
      </div>

      <p className="text-sm font-medium">
        Corrected field:{" "}
        {FIELD_LABELS[item.field_name] ?? item.field_name}
      </p>

      <div className="grid gap-3 md:grid-cols-2">
        <AuditValue
          label="Original value"
          value={item.original_value}
          testId="correction-history-original"
        />

        <AuditValue
          label="Corrected value"
          value={item.corrected_value}
          testId="correction-history-corrected"
        />
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span data-testid="correction-history-actor">
          Corrected by:{" "}
          {item.actor_name ??
            (item.corrected_by === null
              ? "Unavailable"
              : "Unknown user")}
          {item.corrected_by !== null &&
            ` (User #${item.corrected_by})`}
        </span>

        <span>Audit #{item.correction_id}</span>
      </div>

      {item.resource_type === "claim" && (
        <div
          data-testid="correction-history-claim-revision"
          className="space-y-2 rounded-md border p-3 text-sm"
        >
          <p className="font-medium">
            Claim revision: {item.original_revision ?? "Unavailable"}
            {" -> "}
            {item.corrected_revision ?? "Unavailable"}
          </p>

          <p className="text-xs text-muted-foreground">
            Previous verification status:{" "}
            {item.previous_status ?? "Not verified"}
          </p>

          {item.previous_confidence !== null && (
            <p className="text-xs text-muted-foreground">
              Previous confidence:{" "}
              {(item.previous_confidence * 100).toFixed(1)}%
            </p>
          )}

          {item.previous_reason !== null && (
            <AuditValue
              label="Previous verification reason"
              value={item.previous_reason}
              testId="correction-history-previous-reason"
            />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t pt-3 text-xs">
        {positiveInteger(item.document_id) && (
          <span className="text-muted-foreground">
            Source: Document #{item.document_id}
            {positiveInteger(item.page_number) &&
              `, Page ${item.page_number}`}
          </span>
        )}

        {sourcePageAvailable && (
          <Link
            data-testid="correction-history-source"
            to={`/cases/${caseId}/documents/${item.document_id}/pages/${item.page_number}`}
            className="inline-flex items-center gap-1 font-medium underline"
          >
            <ExternalLink className="h-3 w-3" />
            Open Source Page
          </Link>
        )}

        {item.resource_type === "entity" &&
          positiveInteger(item.resource_id) && (
            <Link
              data-testid="correction-history-entity"
              to={`/cases/${caseId}/entities/${item.resource_id}`}
              className="inline-flex items-center gap-1 font-medium underline"
            >
              <ExternalLink className="h-3 w-3" />
              Open Entity Profile
            </Link>
          )}

        {item.resource_type === "document" && (
          <a
            href="#case-documents"
            className="font-medium underline"
          >
            View Case Documents
          </a>
        )}

        {item.resource_type === "event" && (
          <a href="#case-timeline" className="font-medium underline">
            View Timeline
          </a>
        )}

        {item.resource_type === "date" && (
          <a href="#case-extracted-dates" className="font-medium underline">
            View Extracted Dates
          </a>
        )}

        {item.resource_type === "relationship" && (
          <a href="#case-knowledge-graph" className="font-medium underline">
            View Knowledge Graph
          </a>
        )}

        {item.resource_type === "claim" && (
          <a href="#case-claims" className="font-medium underline">
            View Claims and Evidence
          </a>
        )}
      </div>
    </article>
  );
}

type QueryState = {
  resource: CorrectionResourceType | "";
  field: string;
  order: CorrectionHistoryOrder;
  page: number;
  pageSize: number;
  refresh: number;
};

type LoadState =
  | { key: string; status: "loading" }
  | { key: string; status: "error"; message: string }
  | {
      key: string;
      status: "ready";
      data: ApiCorrectionHistoryResponse;
    };

const INITIAL_QUERY: QueryState = {
  resource: "",
  field: "",
  order: "desc",
  page: 1,
  pageSize: 10,
  refresh: 0,
};

export function CorrectionHistory({ caseId }: { caseId: number }) {
  const [query, setQuery] = useState<QueryState>(INITIAL_QUERY);
  const [state, setState] = useState<LoadState | null>(null);

  const requestKey = JSON.stringify([caseId, query]);

  const current =
    state?.key === requestKey ? state : null;

  const data =
    current?.status === "ready" ? current.data : null;

  const loading =
    current === null || current.status === "loading";

  const fields = query.resource
    ? RESOURCE_FIELDS[query.resource]
    : ALL_FIELDS;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    setState({ key: requestKey, status: "loading" });

    const load = async () => {
      try {
        const response = await api.correctionHistory(
          caseId,
          {
            resource_type: query.resource || undefined,
            field_name: query.field || undefined,
            order: query.order,
            page: query.page,
            page_size: query.pageSize,
          },
          controller.signal
        );

        if (!active || controller.signal.aborted) return;

        if (
          response.case_id !== caseId ||
          response.page !== query.page ||
          response.page_size !== query.pageSize ||
          response.order !== query.order ||
          response.resource_type !== (query.resource || null) ||
          response.field_name !== (query.field || null) ||
          response.items.some((item) => item.case_id !== caseId)
        ) {
          throw new Error("Unexpected correction history response.");
        }

        const identities = response.items.map(
          (item) => `${item.resource_type}:${item.correction_id}`
        );

        if (new Set(identities).size !== identities.length) {
          throw new Error("Duplicate correction history records received.");
        }

        const lastPage = Math.max(1, response.total_pages);

        if (query.page > lastPage) {
          setQuery((previous) => ({
            ...previous,
            page: lastPage,
          }));
          return;
        }

        setState({
          key: requestKey,
          status: "ready",
          data: response,
        });
      } catch (error) {
        if (!active || controller.signal.aborted) return;

        setState({
          key: requestKey,
          status: "error",
          message:
            error instanceof Error
              ? error.message
              : "Unable to load correction history.",
        });
      }
    };

    void load();

    return () => {
      active = false;
      controller.abort();
    };
  }, [caseId, query, requestKey]);

  const refresh = () => {
    setQuery((previous) => ({
      ...previous,
      refresh: previous.refresh + 1,
    }));
  };

  return (
    <Card
      id="case-correction-history"
      data-testid="correction-history"
      className="scroll-mt-6"
    >
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            Correction History
          </CardTitle>

          <Button
            variant="outline"
            size="sm"
            data-testid="correction-history-refresh"
            onClick={refresh}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        </div>

        <p className="text-sm text-muted-foreground">
          Read-only audit trail of manual corrections across this case.
          Refresh to retrieve the latest changes.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-sm font-medium">
            Resource type
            <select
              data-testid="correction-history-resource"
              className={selectClass}
              value={query.resource}
              onChange={(event) => {
                const resource = event.target.value as
                  CorrectionResourceType | "";

                setQuery((previous) => ({
                  ...previous,
                  resource,
                  field: "",
                  page: 1,
                }));
              }}
            >
              <option value="">All resources</option>
              {Object.entries(RESOURCE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-medium">
            Corrected field
            <select
              data-testid="correction-history-field"
              className={selectClass}
              value={query.field}
              onChange={(event) =>
                setQuery((previous) => ({
                  ...previous,
                  field: event.target.value,
                  page: 1,
                }))
              }
            >
              <option value="">All fields</option>
              {fields.map((field) => (
                <option key={field} value={field}>
                  {FIELD_LABELS[field] ?? field}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-medium">
            Sort order
            <select
              data-testid="correction-history-order"
              className={selectClass}
              value={query.order}
              onChange={(event) =>
                setQuery((previous) => ({
                  ...previous,
                  order: event.target.value as CorrectionHistoryOrder,
                  page: 1,
                }))
              }
            >
              <option value="desc">Newest first</option>
              <option value="asc">Oldest first</option>
            </select>
          </label>

          <label className="text-sm font-medium">
            Records per page
            <select
              data-testid="correction-history-page-size"
              className={selectClass}
              value={query.pageSize}
              onChange={(event) =>
                setQuery((previous) => ({
                  ...previous,
                  pageSize: Number(event.target.value),
                  page: 1,
                }))
              }
            >
              {[10, 20, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p
            data-testid="correction-history-total"
            className="text-sm text-muted-foreground"
            aria-live="polite"
          >
            {data
              ? `${data.total} correction record${data.total === 1 ? "" : "s"}`
              : "Correction records"}
          </p>

          <Button
            variant="ghost"
            size="sm"
            data-testid="correction-history-reset"
            onClick={() =>
              setQuery((previous) => ({
                ...INITIAL_QUERY,
                refresh: previous.refresh + 1,
              }))
            }
          >
            Reset filters
          </Button>
        </div>

        {loading && (
          <div
            role="status"
            data-testid="correction-history-loading"
            className="flex items-center gap-2 rounded-md border p-5 text-sm"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading correction history...
          </div>
        )}

        {current?.status === "error" && (
          <div
            role="alert"
            data-testid="correction-history-error"
            className="space-y-3 rounded-md border border-destructive p-4"
          >
            <p className="text-sm">{current.message}</p>
            <Button
              variant="outline"
              size="sm"
              data-testid="correction-history-retry"
              onClick={refresh}
            >
              Retry
            </Button>
          </div>
        )}

        {data && data.items.length === 0 && (
          <div
            data-testid="correction-history-empty"
            className="rounded-md border p-6 text-center text-sm text-muted-foreground"
          >
            {query.resource || query.field
              ? "No correction records match the selected filters."
              : "No manual corrections have been recorded for this case."}
          </div>
        )}

        {data && data.items.length > 0 && (
          <div className="space-y-3">
            {data.items.map((item) => (
              <CorrectionRecord
                key={`${item.resource_type}:${item.correction_id}`}
                item={item}
                caseId={caseId}
              />
            ))}
          </div>
        )}

        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <p
              data-testid="correction-history-pagination"
              className="text-sm text-muted-foreground"
            >
              Page {data.page} of {data.total_pages}
              {" | "}
              Records {(data.page - 1) * data.page_size + 1}
              {" - "}
              {(data.page - 1) * data.page_size + data.items.length}
              {" of "}
              {data.total}
            </p>

            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                data-testid="correction-history-previous"
                disabled={data.page <= 1}
                onClick={() =>
                  setQuery((previous) => ({
                    ...previous,
                    page: Math.max(1, previous.page - 1),
                  }))
                }
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Previous
              </Button>

              <Button
                variant="outline"
                size="sm"
                data-testid="correction-history-next"
                disabled={data.page >= data.total_pages}
                onClick={() =>
                  setQuery((previous) => ({
                    ...previous,
                    page: Math.min(data.total_pages, previous.page + 1),
                  }))
                }
              >
                Next
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}