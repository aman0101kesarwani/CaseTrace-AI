from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.schemas.correction_history import (
    CorrectionHistoryItem,
    CorrectionHistoryResponse,
    CorrectionOrder,
    CorrectionResourceType,
)


# All SQL identifiers and expressions are fixed application constants.
# Request values are passed exclusively as bound parameters.
#
# Resource labels and actor names represent current database values.
# Original and corrected values come from the historical audit rows.

RESOURCE_SPECS = (
    (
        "entity",
        "entity_corrections",
        "entities",
        "entity_id",
        "r.name",
        "r.document_id",
        "r.page_id",
    ),
    (
        "event",
        "event_corrections",
        "events",
        "event_id",
        "COALESCE(r.event_type, 'Event')",
        "r.document_id",
        "r.page_id",
    ),
    (
        "date",
        "date_corrections",
        "extracted_dates",
        "extracted_date_id",
        "r.original_text",
        "r.document_id",
        "r.page_id",
    ),
    (
        "document",
        "document_corrections",
        "documents",
        "document_id",
        "r.file_name",
        "r.id",
        "NULL::integer",
    ),
    (
        "relationship",
        "relationship_corrections",
        "relationships",
        "relationship_id",
        "r.relationship_type",
        "r.source_document_id",
        "r.source_page_id",
    ),
    (
        "claim",
        "claim_corrections",
        "claims",
        "claim_id",
        "r.claim_text",
        "NULL::integer",
        "NULL::integer",
    ),
)


def _build_branch(spec):
    (
        resource_type,
        audit_table,
        resource_table,
        foreign_key,
        resource_label,
        document_id,
        page_id,
    ) = spec

    if resource_type == "claim":
        revision_fields = """
            a.original_revision,
            a.corrected_revision,
            a.previous_status,
            a.previous_confidence,
            a.previous_reason
        """
    else:
        revision_fields = """
            NULL::integer AS original_revision,
            NULL::integer AS corrected_revision,
            NULL::text AS previous_status,
            NULL::double precision AS previous_confidence,
            NULL::text AS previous_reason
        """

    return f"""
        SELECT
            a.id AS correction_id,
            r.case_id,
            '{resource_type}'::text AS resource_type,
            r.id AS resource_id,
            CAST({resource_label} AS text) AS resource_label,
            a.field_name,
            a.original_value,
            a.corrected_value,
            a.corrected_by,
            actor.name AS actor_name,
            a.corrected_at,
            (
                a.original_value
                IS NOT DISTINCT FROM a.corrected_value
            ) AS is_unchanged,
            source_document.id AS document_id,
            source_page.id AS page_id,
            source_page.page_number AS page_number,
            {revision_fields}
        FROM {audit_table} AS a
        JOIN {resource_table} AS r
            ON r.id = a.{foreign_key}
        JOIN authorized_case AS permitted
            ON permitted.id = r.case_id
        LEFT JOIN users AS actor
            ON actor.id = a.corrected_by
        LEFT JOIN documents AS source_document
            ON source_document.id = {document_id}
            AND source_document.case_id = r.case_id
        LEFT JOIN document_pages AS source_page
            ON source_page.id = {page_id}
            AND source_page.document_id = source_document.id
        WHERE (
            CAST(:resource_type AS text) IS NULL
            OR '{resource_type}' = :resource_type
        )
        AND (
            CAST(:field_name AS text) IS NULL
            OR a.field_name = :field_name
        )
    """


UNIFIED_BRANCHES = "\nUNION ALL\n".join(
    _build_branch(spec) for spec in RESOURCE_SPECS
)


def get_correction_history(
    db: Session,
    *,
    case_id: int,
    actor_id: int,
    resource_type: CorrectionResourceType | None = None,
    field_name: str | None = None,
    page: int = 1,
    page_size: int = 20,
    order: CorrectionOrder = "desc",
) -> CorrectionHistoryResponse:
    if not 1 <= page <= 1000000:
        raise ValueError("Invalid page")

    if not 1 <= page_size <= 100:
        raise ValueError("Invalid page size")

    if order not in ("asc", "desc"):
        raise ValueError("Invalid ordering")

    if resource_type is not None and resource_type not in {
        spec[0] for spec in RESOURCE_SPECS
    }:
        raise ValueError("Invalid resource type")

    direction = "ASC" if order == "asc" else "DESC"

    # Authorization, total count and page data are evaluated in
    # one PostgreSQL statement and therefore one statement snapshot.
    #
    # The database user's current role is authoritative.
    # A missing or inaccessible case returns no result rows.
    #
    # The LEFT JOIN preserves metadata for empty or out-of-range
    # result pages without disclosing inaccessible cases.

    statement = text(f"""
        WITH authorized_case AS (
            SELECT c.id
            FROM cases AS c
            JOIN users AS requesting_user
                ON requesting_user.id = :actor_id
            WHERE c.id = :case_id
              AND (
                  requesting_user.role = 'ADMIN'
                  OR c.owner_id = requesting_user.id
              )
        ),
        unified AS (
            {UNIFIED_BRANCHES}
        ),
        totals AS (
            SELECT COUNT(*) AS total
            FROM unified
        ),
        page_rows AS (
            SELECT *
            FROM unified
            ORDER BY
                corrected_at {direction},
                resource_type {direction},
                correction_id {direction}
            LIMIT :page_size
            OFFSET :offset
        )
        SELECT
            totals.total,
            page_rows.*
        FROM authorized_case
        CROSS JOIN totals
        LEFT JOIN page_rows ON TRUE
        ORDER BY
            page_rows.corrected_at {direction},
            page_rows.resource_type {direction},
            page_rows.correction_id {direction}
    """)

    rows = db.execute(
        statement,
        {
            "case_id": case_id,
            "actor_id": actor_id,
            "resource_type": resource_type,
            "field_name": field_name,
            "page_size": page_size,
            "offset": (page - 1) * page_size,
        },
    ).mappings().all()

    if not rows:
        raise HTTPException(
            status_code=404,
            detail="Case not found",
        )

    total = int(rows[0]["total"])

    items = [
        CorrectionHistoryItem.model_validate(dict(row))
        for row in rows
        if row["correction_id"] is not None
    ]

    return CorrectionHistoryResponse(
        case_id=case_id,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=(total + page_size - 1) // page_size,
        order=order,
        resource_type=resource_type,
        field_name=field_name,
        items=items,
    )