from sqlalchemy import text
from sqlalchemy.orm import Session


def keyword_search(
    db: Session,
    query: str,
    case_id: int,
    limit: int = 5,
    document_id: int | None = None,
    page_id: int | None = None,
) -> list[dict]:
    """
    Search document chunks belonging to a case using
    PostgreSQL full-text search.
    """

    sql = text(
        """
        SELECT
            dc.id,
            dc.document_id,
            dc.page_id,
            dc.page_number,
            dc.chunk_index,
            dc.text,
            ts_rank_cd(
                to_tsvector('english', dc.text),
                websearch_to_tsquery('english', :query)
            ) AS keyword_score
        FROM document_chunks dc
        JOIN documents d
            ON d.id = dc.document_id
        WHERE d.case_id = :case_id
          AND dc.text IS NOT NULL
          AND to_tsvector('english', dc.text)
              @@ websearch_to_tsquery('english', :query)
        AND (CAST(:document_id AS INTEGER) IS NULL OR dc.document_id = CAST(:document_id AS INTEGER))
        AND (CAST(:page_id AS INTEGER) IS NULL OR dc.page_id = CAST(:page_id AS INTEGER))
        ORDER BY keyword_score DESC
        LIMIT :limit
        """
    )

    result = db.execute(
        sql,
        {
            "query": query,
            "case_id": case_id,
            "limit": limit,
            "document_id": document_id,
            "page_id": page_id,
        },
    )

    return [
        {
            "id": row.id,
            "document_id": row.document_id,
            "page_id": row.page_id,
            "page_number": row.page_number,
            "chunk_index": row.chunk_index,
            "text": row.text,
            "keyword_score": float(row.keyword_score),
        }
        for row in result
    ]