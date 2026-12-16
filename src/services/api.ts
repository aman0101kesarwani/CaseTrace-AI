import {
  endSession,
  SESSION_TOKEN_KEY,
} from "@/services/session";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  "http://localhost:8000/api";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type ValidationIssue = {
  loc?: unknown[];
  msg?: string;
};

function parseErrorDetail(body: string): string | null {
  try {
    const parsed = JSON.parse(body);
    const detail = parsed?.detail;

    if (typeof detail === "string") {
      return detail;
    }

    if (Array.isArray(detail)) {
      const messages = detail
        .map((issue: ValidationIssue) => {
          if (!issue || typeof issue.msg !== "string") {
            return "";
          }

          const field = Array.isArray(issue.loc)
            ? issue.loc
                .filter((part) => part !== "body")
                .join(".")
            : "";

          return field
            ? `${field}: ${issue.msg}`
            : issue.msg;
        })
        .filter(Boolean);

      return messages.length
        ? messages.join("; ")
        : null;
    }
  } catch {
    // Do not display arbitrary HTML or raw server output.
  }

  return null;
}

async function request<T>(
  path: string,
  options?: RequestInit,
  authenticated = true
): Promise<T> {
  const token = authenticated
    ? localStorage.getItem(SESSION_TOKEN_KEY)
    : null;

  if (authenticated && !token) {
    endSession();

    throw new ApiError(
      401,
      "Please sign in to continue."
    );
  }

  const headers = new Headers(options?.headers);

  if (options?.body instanceof FormData) {
    headers.delete("Content-Type");
  } else if (
    options?.body != null &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  headers.delete("Authorization");

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.name === "AbortError"
    ) {
      throw error;
    }

    throw new ApiError(
      0,
      "Unable to connect to the server. Please try again."
    );
  }

  // Ignore responses belonging to a previous account.
  if (
    authenticated &&
    localStorage.getItem(SESSION_TOKEN_KEY) !== token
  ) {
    throw new ApiError(
      401,
      "The authentication session has changed."
    );
  }

  if (!response.ok) {
    if (response.status === 401) {
      if (
        authenticated &&
        localStorage.getItem(SESSION_TOKEN_KEY) === token
      ) {
        endSession();
      }

      throw new ApiError(
        401,
        authenticated
          ? "Your session has expired or is invalid. Please sign in again."
          : "Invalid email or password."
      );
    }

    if (response.status === 403) {
      throw new ApiError(
        403,
        "You do not have permission to perform this action."
      );
    }

    if (response.status === 404) {
      throw new ApiError(
        404,
        "The requested resource was not found or is unavailable."
      );
    }

    if (response.status >= 500) {
      throw new ApiError(
        response.status,
        "A server error occurred. Please try again later."
      );
    }

    const body = await response.text();
    const detail = parseErrorDetail(body);

    throw new ApiError(
      response.status,
      detail ||
        `Request failed (${response.status}). Please check your input.`
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const result = await response.json();

  if (
    authenticated &&
    localStorage.getItem(SESSION_TOKEN_KEY) !== token
  ) {
    throw new ApiError(
      401,
      "The authentication session has changed."
    );
  }

  return result as T;
}

export type LoginResponse = {
  access_token: string;
  token_type: string;
};

export type ApiCase = {
  id: number;
  title: string;
  description?: string | null;
  case_type?: string | null;
  jurisdiction?: string | null;
  case_number?: string | null;
  status: string;
  owner_id?: number | null;
  created_at: string;
  updated_at: string;
};

export type ApiCaseSummary = {
  case_id: number;
  title: string;
  description: string | null;
  case_type: string | null;
  jurisdiction: string | null;
  case_number: string | null;
  status: string;
  statistics: {
    documents: number;
    pages: number;
    entities: number;
    events: number;
    claims: number;
    contradictions: number;
  };
};

export type ApiHumanClaimReview = {
  id: number;
  claim_revision: number;
  claim_id: number;
  review_status: string;
  reviewer_note: string | null;
  reviewed_at: string;
};

export type HumanClaimReviewCreate = {
  expected_revision: number;
  review_status: string;
  reviewer_note?: string;
};

export type ApiEntityCorrection = {
  id: number;
  entity_id: number;
  corrected_by: number | null;
  field_name: string;
  original_value: string | null;
  corrected_value: string | null;
  corrected_at: string;
};

export type EntityCorrectionCreate = {
  field_name: string;
  corrected_value?: string | null;
};

export type ApiEventCorrection = {
  id: number;
  event_id: number;
  corrected_by: number | null;
  field_name: string;
  original_value: string | null;
  corrected_value: string | null;
  corrected_at: string;
};

export type EventCorrectionCreate = {
  field_name: string;
  corrected_value: string | null;
};

export type CaseCreate = {
  title: string;
  description?: string;
  case_type?: string;
  jurisdiction?: string;
  case_number?: string;
  status?: string;
};

export type UserCreate = {
  name: string;
  email: string;
  password: string;
  role?: "ADMIN" | "USER";
  company?: string;
};

export type ApiUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  company?: string | null;
  created_at: string;
};

export type DocumentPage = {
  id: number;
  document_id: number;
  page_number: number;
  extracted_text: string;
};

export type ApiDocument = {
  id: number;
  case_id: number;
  file_name: string;
  document_type?: string | null;
  mime_type?: string | null;
  processing_status: string;
  created_at: string;
};

export type DocumentCorrectionCreate = {
  field_name: "document_type";
  corrected_value: string | null;
};

export type ApiDocumentCorrection = {
  id: number;
  document_id: number;
  corrected_by: number | null;
  field_name: string;
  original_value: string | null;
  corrected_value: string | null;
  corrected_at: string;
};

export type ApiExtractedDate = {
  id: number;
  case_id: number;
  document_id: number;
  page_id: number;
  page_number: number;
  original_text: string;
  normalized_date: string;
  confidence: number | null;
};

export type DateCorrectionCreate = {
  field_name: "normalized_date";
  corrected_value: string;
};

export type ApiDateCorrection = {
  id: number;
  extracted_date_id: number;
  corrected_by: number | null;
  field_name: string;
  original_value: string;
  corrected_value: string;
  corrected_at: string;
};

export type ApiEvent = {
  id: number;
  case_id: number;
  document_id: number;
  page_id: number;
  page_number: number;
  event_date: string | null;
  event_type: string | null;
  description: string;
  confidence: number | null;
};

/* =========================================================
   Claims & Evidence Types
   ========================================================= */

export type ApiClaim = {
  id: number;
  revision: number;
  claim_text: string;
  status: string | null;
  confidence: number | null;
  reason: string | null;
  created_at: string;
};

export type ApiEvidence = {
  id: number;
  claim_revision: number;
  document_chunk_id: number;
  document_id: number;
  document_name: string;
  page_id: number;
  page_number: number;
  chunk_index: number;
  text: string;
  relevance_score: number | null;
  evidence_type: string | null;
  created_at: string;
};

export type ApiClaimsResponse = {
  case_id: number;
  claims: ApiClaim[];
};

export type ApiClaimEvidenceResponse = {
  claim_id: number;
  revision: number;
  claim_text: string;
  evidence: ApiEvidence[];
};

/* =========================================================
   RAG Types
   ========================================================= */

export type ApiRagSource = {
  document_id: number;
  page_id: number;
  page_number: number;
  chunk_index: number;
  semantic_score: number;
  keyword_score: number;
  graph_score: number;
  hybrid_score: number;
  rerank_score: number;
  text: string;
};

export type ApiRagVerification = {
  claim: string;
  status: "SUPPORTED" | "CONTRADICTED" | "INSUFFICIENT";
  confidence: number;
  reason: string;
  sources: ApiRagSource[];
};

export type ApiRagResponse = {
  answer: string;
  sources: ApiRagSource[];
  claims: string[];
  verifications: ApiRagVerification[];
};

/* =========================================================
   Contradiction Types
   ========================================================= */

export type ApiContradictionSource = {
  document_id: number;
  page_id: number;
  page_number: number;
  chunk_index: number;
  similarity: number;
  text: string;
};

export type ApiContradictionResponse = {
  claim_a: string;
  claim_b: string;
  status:
  | "CONTRADICTION_FOUND"
  | "NO_CONTRADICTION"
  | "INSUFFICIENT";
  confidence: number;
  reason: string;
  sources: ApiContradictionSource[];
};

export type ApiContradictionHistoryItem = {
  id: number;
  case_id: number;
  claim_a: string;
  claim_b: string;
  status: string | null;
  confidence: number | null;
  reason: string | null;
  created_at: string;
};

/* =========================================================
   Knowledge Graph Types
   ========================================================= */

export type ApiGraphNode = {
  id: string | number;
  label: string;
  type: string;
  [key: string]: unknown;
};

export type ApiGraphRelationship = {
  id?: string | number;
  source: string | number;
  target: string | number;
  type: string;
  [key: string]: unknown;
};

export type ApiGraph = {
  case_id: number;
  nodes: ApiGraphNode[];
  relationships: ApiGraphRelationship[];
};

export type RelationshipCorrectionCreate = {
  field_name: "relationship_type" | "description";
  corrected_value: string;
};

export type ApiRelationshipCorrection = {
  id: number;
  relationship_id: number;
  corrected_by: number | null;
  field_name: string;
  original_value: string | null;
  corrected_value: string;
  corrected_at: string;
};

export type ClaimCorrectionCreate = {
  field_name: "claim_text";
  corrected_value: string;
  expected_revision: number;
};

export type ApiClaimCorrection = {
  id: number;
  claim_id: number;
  corrected_by: number | null;
  field_name: string;
  original_value: string;
  corrected_value: string;
  original_revision: number;
  corrected_revision: number;
  previous_status: string | null;
  previous_confidence: number | null;
  previous_reason: string | null;
  corrected_at: string;
};

export type CorrectionResourceType =
  | "entity"
  | "event"
  | "date"
  | "document"
  | "relationship"
  | "claim";

export type CorrectionHistoryOrder = "asc" | "desc";

export type CorrectionHistoryQuery = {
  resource_type?: CorrectionResourceType;
  field_name?: string;
  page?: number;
  page_size?: number;
  order?: CorrectionHistoryOrder;
};

export type ApiCorrectionHistoryItem = {
  correction_id: number;
  case_id: number;
  resource_type: CorrectionResourceType;
  resource_id: number;
  resource_label: string;
  field_name: string;
  original_value: string | null;
  corrected_value: string | null;
  corrected_by: number | null;
  actor_name: string | null;
  corrected_at: string;
  is_unchanged: boolean;
  document_id: number | null;
  page_id: number | null;
  page_number: number | null;
  original_revision: number | null;
  corrected_revision: number | null;
  previous_status: string | null;
  previous_confidence: number | null;
  previous_reason: string | null;
};

export type ApiCorrectionHistoryResponse = {
  case_id: number;
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  order: CorrectionHistoryOrder;
  resource_type: CorrectionResourceType | null;
  field_name: string | null;
  items: ApiCorrectionHistoryItem[];
};

export const api = {
  correctionHistory: (
    caseId: number,
    query: CorrectionHistoryQuery = {},
    signal?: AbortSignal
  ) => {
    const params = new URLSearchParams();

    if (query.resource_type) {
      params.set("resource_type", query.resource_type);
    }

    if (query.field_name) {
      params.set("field_name", query.field_name);
    }

    params.set("page", String(query.page ?? 1));
    params.set("page_size", String(query.page_size ?? 20));
    params.set("order", query.order ?? "desc");

    return request<ApiCorrectionHistoryResponse>(
      `/cases/${caseId}/corrections?${params.toString()}`,
      { signal }
    );
  },

  correctClaim: (
    claimId: number,
    data: ClaimCorrectionCreate
  ) =>
    request<ApiClaimCorrection>(
      `/claims/${claimId}/correction`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  claimCorrections: (claimId: number) =>
    request<ApiClaimCorrection[]>(
      `/claims/${claimId}/corrections`
    ),

  reverifyClaim: (
    claimId: number,
    expectedRevision: number
  ) =>
    request<{
      claim_id: number;
      revision: number;
    }>(
      `/claims/${claimId}/reverify`,
      {
        method: "POST",
        body: JSON.stringify({
          expected_revision: expectedRevision,
        }),
      }
    ),

  login: (email: string, password: string) =>
    request<LoginResponse>(
      "/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
      },
      false
    ),

  health: () =>
    request<{ status: string; service: string }>(
      "/health",
      undefined,
      false
    ),

  dashboardStats: () =>
    request<{
      total_cases: number;
      total_documents: number;
      total_ongoing_cases: number;
      total_users: number;
      cases_count_by_type: Record<string, number>;
    }>("/dashboard/stats"),

  listUsers: (signal?: AbortSignal) =>
    request<ApiUser[]>("/users", { signal }),

  createUser: (data: UserCreate) =>
    request<ApiUser>("/users", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  cases: () =>
    request<ApiCase[]>("/cases"),

  getCase: (id: number) =>
    request<ApiCase>(`/cases/${id}`),

  getCaseSummary: (id: number) =>
    request<ApiCaseSummary>(`/cases/${id}/summary`),

  createClaimReview: (
    claimId: number,
    data: HumanClaimReviewCreate
  ) =>
    request<ApiHumanClaimReview>(
      `/claims/${claimId}/review`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    ),

  getClaimReview: (claimId: number) =>
    request<ApiHumanClaimReview | null>(
      `/claims/${claimId}/review`
    ),

  correctEntity: (
    entityId: number,
    data: EntityCorrectionCreate
  ) =>
    request<ApiEntityCorrection>(
      `/entities/${entityId}/correction`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  correctEntityBatch: (
    entityId: number,
    corrections: {
      field_name: "name" | "entity_type" | "description";
      corrected_value: string | null;
    }[]
  ) =>
    request<{
      entity_id: number;
      corrections: ApiEntityCorrection[];
    }>(
      `/entities/${entityId}/corrections`,
      {
        method: "PATCH",
        body: JSON.stringify({ corrections }),
      }
    ),

  getEntityCorrections: (entityId: number) =>
    request<ApiEntityCorrection[]>(
      `/entities/${entityId}/corrections`
    ),

  correctEvent: (
    eventId: number,
    data: EventCorrectionCreate
  ) =>
    request<ApiEventCorrection>(
      `/events/${eventId}/correction`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  correctEventBatch: (
    eventId: number,
    corrections: EventCorrectionCreate[]
  ) =>
    request<ApiEventCorrection[]>(
      `/events/${eventId}/corrections`,
      {
        method: "PATCH",
        body: JSON.stringify({ corrections }),
      }
    ),

  createCase: (data: CaseCreate) =>
    request<ApiCase>("/cases", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  updateCase: (id: number, data: Partial<CaseCreate>) =>
    request<ApiCase>(`/cases/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  deleteCase: (id: number) =>
    request<void>(`/cases/${id}`, {
      method: "DELETE",
    }),

  documents: (caseId: number) =>
    request<ApiDocument[]>(`/cases/${caseId}/documents`),

  correctDocument: (
    documentId: number,
    data: DocumentCorrectionCreate
  ) =>
    request<ApiDocumentCorrection>(
      `/documents/${documentId}/correction`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  dates: (caseId: number) =>
    request<ApiExtractedDate[]>(
      `/cases/${caseId}/dates`
    ),

  correctDate: (
    dateId: number,
    data: DateCorrectionCreate
  ) =>
    request<ApiDateCorrection>(
      `/dates/${dateId}/correction`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  events: (caseId: number) =>
    request<ApiEvent[]>(`/cases/${caseId}/events`),

  claims: (caseId: number) =>
    request<ApiClaimsResponse>(
      `/claims?case_id=${caseId}`
    ),

  claimEvidence: (claimId: number) =>
    request<ApiClaimEvidenceResponse>(
      `/claims/${claimId}/evidence`
    ),

  ragAsk: (
    caseId: number,
    question: string,
    limit = 5
  ) =>
    request<ApiRagResponse>(
      `/rag/ask?case_id=${caseId}&q=${encodeURIComponent(question)}&limit=${limit}`
    ),

  detectContradiction: (
    caseId: number,
    claimA: string,
    claimB: string
  ) =>
    request<ApiContradictionResponse>(
      `/contradictions/detect?case_id=${caseId}&claim_a=${encodeURIComponent(claimA)}&claim_b=${encodeURIComponent(claimB)}`
    ),

  getContradictionHistory: (caseId: number) =>
    request<ApiContradictionHistoryItem[]>(
      `/contradictions/history?case_id=${caseId}`
    ),

  correctRelationship: (
    relationshipId: number,
    data: RelationshipCorrectionCreate
  ) =>
    request<ApiRelationshipCorrection>(
      `/relationships/${relationshipId}/correction`,
      {
        method: "PATCH",
        body: JSON.stringify(data),
      }
    ),

  graph: (caseId: number) =>
    request<ApiGraph>(`/graph/${caseId}`),

  pages: (caseId: number, documentId: number) =>
    request<DocumentPage[]>(
      `/cases/${caseId}/documents/${documentId}/pages`
    ),

  uploadDocument: async (
    caseId: number,
    file: File,
    documentType?: string
  ) => {
    const form = new FormData();

    form.append("file", file);

    if (documentType) {
      form.append("document_type", documentType);
    }

    return request<ApiDocument>(
      `/cases/${caseId}/documents`,
      {
        method: "POST",
        body: form,
      }
    );
  },
};