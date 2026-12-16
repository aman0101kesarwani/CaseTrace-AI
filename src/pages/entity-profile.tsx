import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  FileText,
  Network,
  User,
} from "lucide-react";

import {
  api,
  ApiEntityCorrection,
  ApiGraphNode,
  ApiGraphRelationship,
} from "@/services/api";

function getNodeLabels(node: ApiGraphNode): string[] {
  const labels = (node as unknown as { labels?: unknown }).labels;

  if (Array.isArray(labels)) {
    return labels.map(String);
  }

  return [];
}

function getNodeProperties(
  node: ApiGraphNode
): Record<string, unknown> {
  const properties = (node as unknown as { properties?: unknown })
    .properties;

  if (properties && typeof properties === "object") {
    return properties as Record<string, unknown>;
  }

  return {};
}

function getNodeName(node: ApiGraphNode): string {
  const properties = getNodeProperties(node);

  const candidates = [
    properties.name,
    properties.title,
    properties.file_name,
    properties.event_type,
  ];

  const value = candidates.find(
    (item) => typeof item === "string" && item.trim()
  );

  return value ? String(value) : `Node ${node.id}`;
}

function getNodeType(node: ApiGraphNode): string {
  const labels = getNodeLabels(node);

  if (labels.includes("Entity")) {
    return "Entity";
  }

  if (labels.includes("Event")) {
    return "Event";
  }

  if (labels.includes("DocumentPage")) {
    return "DocumentPage";
  }

  if (labels.includes("Document")) {
    return "Document";
  }

  return node.type || labels[0] || "Unknown";
}

function getNodePropertyText(
  node: ApiGraphNode,
  key: string
): string | null {
  const properties = getNodeProperties(node);
  const value = properties[key];

  if (value === null || value === undefined) {
    return null;
  }

  return String(value);
}

export function EntityProfile() {
  const { caseId, entityId } = useParams<{
    caseId: string;
    entityId: string;
  }>();

  return (
    <EntityProfileContent
      key={`${caseId}:${entityId}`}
    />
  );
}

function EntityProfileContent() {
  const { caseId, entityId } = useParams<{
    caseId: string;
    entityId: string;
  }>();

  const parsedCaseId = Number(caseId);

  const navigate = useNavigate();

  const [nodes, setNodes] = useState<ApiGraphNode[]>([]);
  const [relationships, setRelationships] =
    useState<ApiGraphRelationship[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editEntityType, setEditEntityType] = useState("");
  const [editDescription, setEditDescription] = useState("");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const [history, setHistory] = useState<ApiEntityCorrection[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const mutationRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (
      !Number.isSafeInteger(parsedCaseId) ||
      parsedCaseId <= 0 ||
      !Number.isSafeInteger(Number(entityId)) ||
      Number(entityId) <= 0
    ) {
      setError("Invalid case or entity ID.");
      setLoading(false);
      return;
    }

    let cancelled = false;

    const loadGraph = async () => {
      try {
        setLoading(true);
        setError(null);

        const graph = await api.graph(parsedCaseId);

        if (!cancelled) {
          setNodes(graph.nodes);
          setRelationships(graph.relationships);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load entity profile."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadGraph();

    return () => {
      cancelled = true;
    };
  }, [parsedCaseId, entityId]);

  const entity = useMemo(() => {
    return (
      nodes.find((node) => {
        if (getNodeType(node) !== "Entity") {
          return false;
        }

        const properties = getNodeProperties(node);

        return (
          String(properties.postgres_id) === String(entityId)
        );
      }) ?? null
    );
  }, [nodes, entityId]);

  useEffect(() => {
    if (!entity) {
      return;
    }

    const properties = getNodeProperties(entity);

    setEditName(
      typeof properties.name === "string"
        ? properties.name
        : ""
    );

    setEditEntityType(
      typeof properties.entity_type === "string"
        ? properties.entity_type
        : ""
    );

    setEditDescription(
      typeof properties.description === "string"
        ? properties.description
        : ""
    );
  }, [entity]);

  useEffect(() => {
    if (!entity) {
      return;
    }

    let cancelled = false;

    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError(null);

      try {
        const rows = await api.getEntityCorrections(
          Number(getNodeProperties(entity).postgres_id)
        );

        if (!cancelled) {
          setHistory(rows);
        }
      } catch (err) {
        if (!cancelled) {
          setHistoryError(
            err instanceof Error
              ? err.message
              : "Failed to load correction history."
          );
        }
      } finally {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      }
    };

    void loadHistory();

    return () => {
      cancelled = true;
    };
  }, [entity]);

  const relatedNodes = useMemo(() => {
    if (!entity) {
      return [];
    }

    const connectedIds = new Set<string>();

    relationships.forEach((relationship) => {
      const source = String(relationship.source);
      const target = String(relationship.target);
      const entityNodeId = String(entity.id);

      if (source === entityNodeId) {
        connectedIds.add(target);
      }

      if (target === entityNodeId) {
        connectedIds.add(source);
      }
    });

    return nodes.filter(
      (node) =>
        connectedIds.has(String(node.id)) &&
        getNodeType(node) !== "Entity"
    );
  }, [entity, nodes, relationships]);

  const refreshEntity = async () => {
    const graph = await api.graph(parsedCaseId);

    const refreshed = graph.nodes.find(
      (node) =>
        getNodeType(node) === "Entity" &&
        String(getNodeProperties(node).postgres_id) === String(entityId)
    );

    if (!refreshed) {
      throw new Error("Entity is no longer available in this graph.");
    }

    if (mountedRef.current) {
      setNodes(graph.nodes);
      setRelationships(graph.relationships);
    }
  };

  const handleRefresh = async () => {
    if (mutationRef.current) {
      return;
    }

    mutationRef.current = true;
    setRefreshing(true);
    setSaveError(null);

    try {
      await refreshEntity();

      if (mountedRef.current) {
        setRefreshRequired(false);
        setIsEditing(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        setRefreshRequired(true);
        setSaveError(
          err instanceof Error
            ? err.message
            : "Unable to refresh entity information."
        );
      }
    } finally {
      mutationRef.current = false;

      if (mountedRef.current) {
        setRefreshing(false);
      }
    }
  };

  const handleSaveEntity = async () => {
    if (!entity || mutationRef.current || refreshRequired) {
      return;
    }

    setSaveError(null);
    setSaveSuccess(null);

    const name = editName.trim();
    const type = editEntityType.trim();
    const description = editDescription.trim() || null;

    if (!name || name.length > 255) {
      setSaveError("Entity name must contain 1 to 255 characters.");
      return;
    }

    if (!["PERSON", "ORGANIZATION", "LOCATION"].includes(type)) {
      setSaveError("Please select a valid entity type.");
      return;
    }

    if (description && description.length > 10000) {
      setSaveError("Description must not exceed 10,000 characters.");
      return;
    }

    if ([name, type, description].some(
      (value) => value?.includes("\u0000")
    )) {
      setSaveError("Correction values contain an invalid character.");
      return;
    }

    const properties = getNodeProperties(entity);
    const postgresEntityId = Number(properties.postgres_id);

    if (!Number.isSafeInteger(postgresEntityId) || postgresEntityId <= 0) {
      setSaveError("Invalid PostgreSQL entity ID.");
      return;
    }

    const candidates: {
      field_name: "name" | "entity_type" | "description";
      corrected_value: string | null;
    }[] = [
      { field_name: "name", corrected_value: name },
      { field_name: "entity_type", corrected_value: type },
      { field_name: "description", corrected_value: description },
    ];

    const corrections = candidates.filter(
      (correction) =>
        correction.corrected_value !==
        (properties[correction.field_name] ?? null)
    );

    if (corrections.length === 0) {
      setSaveError("No changes to save.");
      return;
    }

    mutationRef.current = true;
    setSaving(true);

    let committed = false;

    try {
      await api.correctEntityBatch(
        postgresEntityId,
        corrections
      );

      committed = true;

      if (!mountedRef.current) {
        return;
      }

      setIsEditing(false);
      setRefreshRequired(true);
      setSaveSuccess("Entity correction saved successfully.");

      await refreshEntity();

      if (mountedRef.current) {
        setRefreshRequired(false);
      }
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }

      // A failed response does not always prove that a write failed.
      // Refresh before allowing another correction attempt.
      setRefreshRequired(true);
      setIsEditing(false);

      setSaveError(
        committed
          ? "Correction saved, but refresh failed. Refresh before editing again."
          : (
              err instanceof Error
                ? err.message
                : "Correction request failed."
            ) + " Refresh before retrying."
      );
    } finally {
      mutationRef.current = false;

      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  if (loading) {
    return (
      <div className="p-6">
        <div className="rounded-lg border bg-background p-8 text-center">
          Loading entity profile...
        </div>
      </div>
    );
  }

  if (error || !entity) {
    return (
      <div className="p-6">
        <Link
          to={`/cases/${caseId}`}
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Case
        </Link>

        <div className="rounded-lg border bg-background p-8 text-center">
          <p className="font-medium">Entity not found</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {error ?? "The requested entity could not be found in this case."}
          </p>
        </div>
      </div>
    );
  }

  const labels = getNodeLabels(entity);
  const entityType =
    getNodePropertyText(entity, "entity_type") ?? "ENTITY";

  const mentions = relationships.filter(
    (relationship) =>
      relationship.type === "MENTIONS" &&
      (String(relationship.source) === String(entity.id) ||
        String(relationship.target) === String(entity.id))
  ).length;
  const description = getNodePropertyText(entity, "description");

  return (
    <div className="p-6">
      <Link
        to={`/cases/${caseId}`}
        className="mb-5 inline-flex items-center gap-2 text-sm font-medium hover:underline"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Case
      </Link>

      <div className="mb-6">
        <div className="flex items-start gap-4">
          <div className="rounded-xl border bg-muted/30 p-3">
            {entityType.toUpperCase() === "PERSON" ? (
              <User className="h-6 w-6" />
            ) : (
              <Building2 className="h-6 w-6" />
            )}
          </div>

          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {getNodeName(entity)}
            </h1>

            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{entityType}</span>

              {labels
                .filter((label) => label !== "Entity")
                .map((label) => (
                  <span
                    key={label}
                    className="rounded-full border px-2 py-0.5 text-xs"
                  >
                    {label}
                  </span>
                ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="rounded-xl border bg-background p-5">
          <div className="flex items-center gap-3">
            <Network className="h-5 w-5" />
            <div>
              <p className="text-sm text-muted-foreground">
                Entity ID
              </p>
              <p className="font-semibold">{String(entity.id)}</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border bg-background p-5">
          <div className="flex items-center gap-3">
            <FileText className="h-5 w-5" />
            <div>
              <p className="text-sm text-muted-foreground">
                Mentions
              </p>
              <p className="font-semibold">
                {mentions ?? "Not available"}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border bg-background p-5">
          <div className="flex items-center gap-3">
            <CalendarDays className="h-5 w-5" />
            <div>
              <p className="text-sm text-muted-foreground">
                Graph Nodes
              </p>
              <p className="font-semibold">{nodes.length}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 rounded-xl border bg-background p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Entity Information</h2>

          <button
            type="button"
            data-testid="entity-edit-toggle"
            disabled={saving || refreshing || refreshRequired}
            onClick={() => {
              const properties = getNodeProperties(entity);

              setEditName(String(properties.name ?? ""));
              setEditEntityType(String(properties.entity_type ?? ""));
              setEditDescription(String(properties.description ?? ""));
              setSaveError(null);
              setSaveSuccess(null);
              setIsEditing((value) => !value);
            }}
            className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted"
          >
            {isEditing ? "Cancel" : "Edit Entity"}
          </button>
        </div>

        {getNodeProperties(entity).graph_sync_pending === true && (
          <p
            data-testid="entity-sync-pending"
            className="mt-3 text-sm text-muted-foreground"
          >
            Graph synchronization pending. Current entity values are shown
            from PostgreSQL.
          </p>
        )}

        {saveSuccess && (
          <p role="status" className="mt-3 text-sm text-green-600">
            {saveSuccess}
          </p>
        )}

        {saveError && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {saveError}
          </p>
        )}

        <button
          type="button"
          data-testid="entity-refresh"
          onClick={handleRefresh}
          disabled={saving || refreshing}
          className="mt-3 rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50"
        >
          {refreshing ? "Refreshing..." : "Refresh Entity"}
        </button>

        {refreshRequired && (
          <p className="mt-2 text-sm text-muted-foreground">
            Refresh the current entity before making another correction.
          </p>
        )}

        {isEditing && (
          <div className="mt-4 space-y-4 rounded-lg border p-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">
                Name
              </label>

              <input
                aria-label="Entity name"
                data-testid="entity-edit-name"
                maxLength={255}
                disabled={saving || refreshing || refreshRequired}
                value={editName}
                onChange={(event) =>
                  setEditName(event.target.value)
                }
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">
                Entity Type
              </label>

              <select
                aria-label="Entity type"
                data-testid="entity-edit-type"
                disabled={saving || refreshing || refreshRequired}
                value={editEntityType}
                onChange={(event) =>
                  setEditEntityType(event.target.value)
                }
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                <option value="PERSON">Person</option>
                <option value="ORGANIZATION">Organization</option>
                <option value="LOCATION">Location</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">
                Description
              </label>

              <textarea
                aria-label="Entity description"
                data-testid="entity-edit-description"
                maxLength={10000}
                disabled={saving || refreshing || refreshRequired}
                value={editDescription}
                onChange={(event) =>
                  setEditDescription(event.target.value)
                }
                className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-3">
              <button
                type="button"
                data-testid="entity-save"
                onClick={handleSaveEntity}
                disabled={saving || refreshing || refreshRequired}
                className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        )}


        <div className="mt-4 space-y-3">
          <div>
            <p className="text-xs font-medium uppercase text-muted-foreground">
              Name
            </p>
            <p className="mt-1 text-sm">{getNodeName(entity)}</p>
          </div>

          <div>
            <p className="text-xs font-medium uppercase text-muted-foreground">
              Entity Type
            </p>
            <p className="mt-1 text-sm">{entityType}</p>
          </div>

          {description && (
            <div>
              <p className="text-xs font-medium uppercase text-muted-foreground">
                Description
              </p>
              <p className="mt-1 text-sm leading-6">{description}</p>
            </div>
          )}
        </div>
      </div>

      <section
        data-testid="entity-correction-history"
        className="mt-5 rounded-xl border bg-background p-5"
      >
        <h2 className="font-semibold">Correction History</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Original and corrected values recorded for this entity.
        </p>

        {historyLoading ? (
          <p className="mt-3 text-sm">Loading correction history...</p>
        ) : historyError ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {historyError}
          </p>
        ) : history.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No corrections recorded.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {history.map((row) => (
              <article
                key={row.id}
                data-testid={`entity-history-${row.id}`}
                className="rounded-lg border p-3 text-sm"
              >
                <p className="font-medium">
                  {row.field_name.replace(/_/g, " ")}
                </p>

                <div className="mt-2 grid gap-3 md:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Original</p>
                    <p className="whitespace-pre-wrap break-words">
                      {row.original_value ?? "Not set"}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Corrected</p>
                    <p className="whitespace-pre-wrap break-words">
                      {row.corrected_value ?? "Not set"}
                    </p>
                  </div>
                </div>

                <p className="mt-2 text-xs text-muted-foreground">
                  {row.corrected_by === null
                    ? "User unavailable"
                    : `User ID: ${row.corrected_by}`}
                  {" | "}
                  {new Date(row.corrected_at).toLocaleString()}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="mt-5 rounded-xl border bg-background p-5">
        <div className="flex items-center gap-2">
          <Network className="h-5 w-5" />
          <h2 className="font-semibold">Associated Graph Data</h2>
        </div>

        <p className="mt-1 text-sm text-muted-foreground">
          Documents open in the document viewer, and events open their
          source document page when available.
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {relatedNodes.slice(0, 12).map((node) => {
            const nodeType = getNodeType(node);
            const nodeProperties = getNodeProperties(node);

            const relationshipType =
              relationships.find((relationship) => {
                const source = String(relationship.source);
                const target = String(relationship.target);
                const entityNodeId = String(entity.id);
                const nodeId = String(node.id);

                return (
                  (source === entityNodeId && target === nodeId) ||
                  (source === nodeId && target === entityNodeId)
                );
              })?.type ?? null;

            let navigationTarget: string | null = null;

            if (nodeType === "Document") {
              const documentId = nodeProperties.postgres_id;

              if (
                typeof documentId === "number" ||
                typeof documentId === "string"
              ) {
                navigationTarget =
                  `/cases/${caseId}/documents/${encodeURIComponent(
                    String(documentId)
                  )}/pages/1`;
              }
            }

            if (nodeType === "Event") {
              const pageId = nodeProperties.page_id;

              if (
                typeof pageId === "number" ||
                typeof pageId === "string"
              ) {
                const sourcePage = nodes.find((candidate) => {
                  if (getNodeType(candidate) !== "DocumentPage") {
                    return false;
                  }

                  const candidateProperties =
                    getNodeProperties(candidate);

                  return String(candidateProperties.postgres_id) ===
                    String(pageId);
                });

                if (sourcePage) {
                  const sourcePageProperties =
                    getNodeProperties(sourcePage);

                  const documentId =
                    sourcePageProperties.document_id;

                  const pageNumber =
                    sourcePageProperties.page_number;

                  const eventDate = nodeProperties.event_date;

                  if (
                    (typeof documentId === "number" ||
                      typeof documentId === "string") &&
                    (typeof pageNumber === "number" ||
                      typeof pageNumber === "string")
                  ) {
                    navigationTarget =
                      `/cases/${caseId}/documents/${encodeURIComponent(
                        String(documentId)
                      )}/pages/${encodeURIComponent(
                        String(pageNumber)
                      )}${typeof eventDate === "number" ||
                        typeof eventDate === "string"
                        ? `?highlight=${encodeURIComponent(
                          String(eventDate)
                        )}`
                        : ""
                      }`;
                  }
                }
              }
            }

            if (nodeType === "DocumentPage") {
              const documentId = nodeProperties.document_id;
              const pageNumber = nodeProperties.page_number;

              if (
                (typeof documentId === "number" ||
                  typeof documentId === "string") &&
                (typeof pageNumber === "number" ||
                  typeof pageNumber === "string")
              ) {
                navigationTarget =
                  `/cases/${caseId}/documents/${encodeURIComponent(
                    String(documentId)
                  )}/pages/${encodeURIComponent(
                    String(pageNumber)
                  )}`;
              }
            }

            const cardClassName =
              "rounded-lg border p-3" +
              (navigationTarget
                ? " cursor-pointer transition-colors hover:bg-muted/50"
                : "");

            if (navigationTarget) {
              return (
                <button
                  key={String(node.id)}
                  type="button"
                  className={`${cardClassName} w-full text-left`}
                  onClick={() => navigate(navigationTarget)}
                >
                  <p className="text-sm font-medium">
                    {getNodeName(node)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {relationshipType && `${relationshipType} � `}
                    {nodeType}
                    {nodeType === "Event" &&
                      Boolean(nodeProperties.event_date) &&
                      ` � ${String(nodeProperties.event_date)}`}
                    {nodeType === "Event" &&
                      Boolean(nodeProperties.page_number) &&
                      ` � Page ${String(nodeProperties.page_number)}`}
                    {" � Open"}
                  </p>
                </button>
              );
            }

            return (
              <div
                key={String(node.id)}
                className={cardClassName}
              >
                <p className="text-sm font-medium">
                  {getNodeName(node)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {nodeType}
                </p>
              </div>
            );
          })}

          {relatedNodes.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No associated graph data available.
            </p>
          )}
        </div>
      </div>
    </div >
  );
}











