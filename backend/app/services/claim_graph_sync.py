import logging
from datetime import datetime, timezone

from app.database.connection import SessionLocal
from app.database.neo4j import get_neo4j_driver

from app.models.claim import Claim
from app.models.claim_graph_sync import ClaimGraphSync
from app.models.document import Document, DocumentPage
from app.models.document_chunk import DocumentChunk
from app.models.evidence import Evidence


logger = logging.getLogger(__name__)


def build_claim_projection(db, claim):

    rows = (
        db.query(Evidence, DocumentChunk, DocumentPage, Document)
        .join(
            DocumentChunk,
            Evidence.document_chunk_id == DocumentChunk.id,
        )
        .join(
            DocumentPage,
            DocumentChunk.page_id == DocumentPage.id,
        )
        .join(
            Document,
            DocumentChunk.document_id == Document.id,
        )
        .filter(
            Evidence.claim_id == claim.id,
            Evidence.claim_revision == claim.revision,
        )
        .order_by(Evidence.id)
        .all()
    )

    expected = (
        db.query(Evidence)
        .filter(
            Evidence.claim_id == claim.id,
            Evidence.claim_revision == claim.revision,
        )
        .count()
    )

    if len(rows) != expected:
        raise RuntimeError("Incomplete claim evidence provenance")

    evidence = []

    for item, chunk, page, document in rows:

        if (
            document.case_id != claim.case_id
            or page.document_id != document.id
        ):
            raise RuntimeError("Cross-case evidence provenance")

        evidence.append({
            "postgres_id": item.id,
            "page_id": page.id,
            "case_id": claim.case_id,
            "claim_revision": claim.revision,
            "document_chunk_id": chunk.id,
            "relevance_score": item.relevance_score,
            "evidence_type": item.evidence_type,
        })

    return {
        "claim_id": claim.id,
        "case_id": claim.case_id,
        "properties": {
            "postgres_id": claim.id,
            "case_id": claim.case_id,
            "claim_text": claim.claim_text,
            "revision": claim.revision,
            "status": claim.status,
            "confidence": claim.confidence,
            "reason": claim.reason,
            "created_at": (
                claim.created_at.isoformat()
                if claim.created_at
                else None
            ),
        },
        "evidence": evidence,
    }


def reconcile_claim_graph(tx, projection):

    claim_id = projection["claim_id"]
    case_id = projection["case_id"]
    evidence = projection["evidence"]

    existing = tx.run(
        """
        MATCH (c:Claim {postgres_id: $claim_id})
        RETURN count(c) AS matched,
               collect(c.case_id) AS case_ids
        """,
        claim_id=claim_id,
    ).single()

    if existing["matched"] > 1:
        raise RuntimeError("Duplicate graph claim nodes")

    if (
        existing["matched"] == 1
        and existing["case_ids"] != [case_id]
    ):
        raise RuntimeError("Graph claim case mismatch")

    # Validate all target pages before changing the graph.
    for page_id in sorted({
        item["page_id"] for item in evidence
    }):

        page = tx.run(
            """
            MATCH (p:DocumentPage {postgres_id: $page_id})
            RETURN count(p) AS matched,
                   collect(p.case_id) AS case_ids
            """,
            page_id=page_id,
        ).single()

        if (
            page["matched"] != 1
            or page["case_ids"] != [case_id]
        ):
            raise RuntimeError("Missing or ambiguous evidence page")

    # Preserve existing node identity and unrelated properties.
    node = tx.run(
        """
        MERGE (c:Claim {postgres_id: $claim_id})
        SET c += $properties
        RETURN count(c) AS updated
        """,
        claim_id=claim_id,
        properties=projection["properties"],
    ).single()

    if node["updated"] != 1:
        raise RuntimeError("Unexpected graph claim count")

    # Validate existing evidence edge ownership.
    existing_edges = tx.run(
        """
        MATCH (c:Claim {postgres_id: $claim_id})
              -[r:SUPPORTED_BY]->(p)
        RETURN r.postgres_id AS evidence_id,
               p.postgres_id AS page_id,
               p.case_id AS case_id,
               r.case_id AS edge_case_id,
               labels(p) AS labels
        """,
        claim_id=claim_id,
    ).data()

    seen = set()

    for edge in existing_edges:

        if (
            edge["evidence_id"] is None
            or edge["evidence_id"] in seen
            or edge["case_id"] != case_id
            or edge["edge_case_id"] != case_id
            or "DocumentPage" not in edge["labels"]
        ):
            raise RuntimeError("Invalid existing claim evidence edge")

        seen.add(edge["evidence_id"])

    current = {
        item["postgres_id"]: item
        for item in evidence
    }

    for edge in existing_edges:

        item = current.get(edge["evidence_id"])

        if (
            item is not None
            and item["page_id"] != edge["page_id"]
        ):
            raise RuntimeError("Evidence edge endpoint mismatch")

    # Remove only obsolete SUPPORTED_BY edges for this claim.
    # Historical PostgreSQL evidence remains untouched.
    tx.run(
        """
        MATCH (c:Claim {postgres_id: $claim_id})
              -[r:SUPPORTED_BY]->()
        WHERE NOT r.postgres_id IN $current_ids
        DELETE r
        """,
        claim_id=claim_id,
        current_ids=list(current),
    ).consume()

    for item in evidence:

        # Reject evidence IDs attached to other claims or pages.
        conflicts = tx.run(
            """
            MATCH (a)-[r:SUPPORTED_BY {
                postgres_id: $evidence_id
            }]->(b)
            RETURN count(r) AS matched,
                   collect({
                       claim_id: a.postgres_id,
                       page_id: b.postgres_id,
                       labels: labels(a)
                   }) AS endpoints
            """,
            evidence_id=item["postgres_id"],
        ).single()

        if conflicts["matched"] > 1:
            raise RuntimeError("Duplicate graph evidence identity")

        if conflicts["matched"] == 1:

            endpoint = conflicts["endpoints"][0]

            if (
                endpoint["claim_id"] != claim_id
                or endpoint["page_id"] != item["page_id"]
                or "Claim" not in endpoint["labels"]
            ):
                raise RuntimeError("Graph evidence identity conflict")

        properties = {
            key: value
            for key, value in item.items()
            if key != "page_id"
        }

        result = tx.run(
            """
            MATCH (c:Claim {
                postgres_id: $claim_id,
                case_id: $case_id
            })
            MATCH (p:DocumentPage {
                postgres_id: $page_id,
                case_id: $case_id
            })
            MERGE (c)-[r:SUPPORTED_BY {
                postgres_id: $evidence_id
            }]->(p)
            SET r += $properties
            RETURN count(r) AS updated
            """,
            claim_id=claim_id,
            case_id=case_id,
            page_id=item["page_id"],
            evidence_id=item["postgres_id"],
            properties=properties,
        ).single()

        if result["updated"] != 1:
            raise RuntimeError("Unexpected evidence edge count")

    result = tx.run(
        """
        MATCH (c:Claim {postgres_id: $claim_id})
        OPTIONAL MATCH (c)-[r:SUPPORTED_BY]->()
        RETURN count(r) AS matched
        """,
        claim_id=claim_id,
    ).single()

    if result["matched"] != len(evidence):
        raise RuntimeError("Incomplete graph evidence reconciliation")

    return len(evidence)


def synchronize_locked_claim(db, claim):

    projection = build_claim_projection(db, claim)

    driver = get_neo4j_driver()

    with driver.session() as session:

        return session.execute_write(
            reconcile_claim_graph,
            projection,
        )


def process_claim_graph_sync(claim_id: int) -> bool:

    try:

        with SessionLocal() as db:

            # Claim row first, queue row second.
            claim = (
                db.query(Claim)
                .filter(Claim.id == claim_id)
                .populate_existing()
                .with_for_update()
                .first()
            )

            if claim is None:
                return True

            pending = (
                db.query(ClaimGraphSync)
                .filter(
                    ClaimGraphSync.claim_id == claim_id
                )
                .populate_existing()
                .with_for_update()
                .first()
            )

            if pending is None:
                return True

            try:

                synchronize_locked_claim(db, claim)

            except Exception as exc:

                pending.attempts += 1
                pending.last_error = type(exc).__name__
                pending.updated_at = datetime.now(
                    timezone.utc
                ).replace(tzinfo=None)

                db.commit()

                logger.warning(
                    "Claim graph sync pending for claim %s: %s",
                    claim_id,
                    type(exc).__name__,
                )

                return False

            db.delete(pending)
            db.commit()

            return True

    except Exception:

        logger.exception(
            "Unable to process claim graph sync for %s",
            claim_id,
        )

        return False


def retry_pending_claim_graph_sync(limit: int = 10):

    with SessionLocal() as db:

        rows = (
            db.query(ClaimGraphSync.claim_id)
            .order_by(
                ClaimGraphSync.updated_at,
                ClaimGraphSync.claim_id,
            )
            .limit(limit)
            .all()
        )

        ids = [row[0] for row in rows]

    succeeded = sum(
        process_claim_graph_sync(claim_id)
        for claim_id in ids
    )

    return {
        "processed": len(ids),
        "succeeded": succeeded,
        "failed": len(ids) - succeeded,
    }
