from sqlalchemy import func, or_, case

from app.database.connection import SessionLocal
from app.database.neo4j import get_neo4j_driver
from app.models.claim import Claim
from app.models.claim_graph_sync import ClaimGraphSync
from app.models.entity import Entity
from app.models.entity_graph_sync import EntityGraphSync
from app.services.entity_graph_sync import ENTITY_LABELS


def graph_search(
    query: str,
    case_id: int,
    limit: int = 5,
) -> list[dict]:
    """
    Search case-scoped Neo4j graph nodes using lexical matching.

    Each non-empty query term is matched independently against
    relevant graph node properties. Nodes matching more query
    terms receive a higher graph score.
    """
    query_terms = [
        term.strip().lower()
        for term in query.split()
        if term.strip()
    ]

    if limit <= 0:
        return []

    if not query_terms:
        return []

    driver = get_neo4j_driver()

    cypher = """
        MATCH (n)
        WHERE n.case_id = $case_id
          AND NOT n:Claim
          AND NOT n:Entity
          AND any(
              term IN $query_terms
              WHERE
                  toLower(coalesce(n.name, '')) CONTAINS term
                  OR toLower(coalesce(n.claim_text, '')) CONTAINS term
                  OR toLower(coalesce(n.event_type, '')) CONTAINS term
                  OR toLower(coalesce(n.description, '')) CONTAINS term
                  OR toLower(coalesce(n.file_name, '')) CONTAINS term
          )
        WITH n,
             [
                 term IN $query_terms
                 WHERE
                     toLower(coalesce(n.name, '')) CONTAINS term
                     OR toLower(coalesce(n.claim_text, '')) CONTAINS term
                     OR toLower(coalesce(n.event_type, '')) CONTAINS term
                     OR toLower(coalesce(n.description, '')) CONTAINS term
                     OR toLower(coalesce(n.file_name, '')) CONTAINS term
             ] AS matched_terms
        WITH n,
             matched_terms,
             toFloat(size(matched_terms)) / size($query_terms) AS graph_score
        RETURN
            n.postgres_id AS postgres_id,
            labels(n) AS labels,
            properties(n) AS properties,
            graph_score
        ORDER BY graph_score DESC, postgres_id
        LIMIT $limit
    """

    with driver.session() as session:
        result = session.run(
            cypher,
            case_id=case_id,
            query_terms=query_terms,
            limit=limit,
        )

        graph_results = [
            {
                "postgres_id": record["postgres_id"],
                "labels": record["labels"],
                "properties": record["properties"],
                "graph_score": float(record["graph_score"]),
            }
            for record in result
        ]

    # Claims are read from PostgreSQL, not from potentially
    # stale Neo4j claim properties.
    with SessionLocal() as db:

        predicates = [
            func.strpos(
                func.lower(Claim.claim_text),
                term,
            ) > 0
            for term in query_terms
        ]

        matched_count = sum(
            case((predicate, 1), else_=0)
            for predicate in predicates
        )

        rows = (
            db.query(
                Claim,
                ClaimGraphSync.claim_id.label("pending_id"),
                matched_count.label("matched_count"),
            )
            .outerjoin(
                ClaimGraphSync,
                ClaimGraphSync.claim_id == Claim.id,
            )
            .filter(
                Claim.case_id == case_id,
                or_(*predicates),
            )
            .order_by(
                matched_count.desc(),
                Claim.id,
            )
            .limit(limit)
            .all()
        )

        for claim, pending_id, matches in rows:

            graph_results.append({
                "postgres_id": claim.id,
                "labels": ["Claim"],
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
                    "graph_sync_pending": pending_id is not None,
                },
                "graph_score": (
                    float(matches) / len(query_terms)
                ),
            })

        # Entity names and descriptions must be matched against
        # current PostgreSQL values rather than stale Neo4j values.
        entity_predicates = [
            or_(
                func.strpos(
                    func.lower(Entity.name),
                    term,
                ) > 0,
                func.strpos(
                    func.lower(
                        func.coalesce(Entity.description, "")
                    ),
                    term,
                ) > 0,
            )
            for term in query_terms
        ]

        entity_matched_count = sum(
            case((predicate, 1), else_=0)
            for predicate in entity_predicates
        )

        entity_rows = (
            db.query(
                Entity,
                EntityGraphSync.entity_id.label("pending_id"),
                entity_matched_count.label("matched_count"),
            )
            .outerjoin(
                EntityGraphSync,
                EntityGraphSync.entity_id == Entity.id,
            )
            .filter(
                Entity.case_id == case_id,
                or_(*entity_predicates),
            )
            .order_by(
                entity_matched_count.desc(),
                Entity.id,
            )
            .limit(limit)
            .all()
        )

        for entity, pending_id, matches in entity_rows:

            labels = ["Entity"]

            subtype = ENTITY_LABELS.get(entity.entity_type)

            if subtype is not None:
                labels.append(subtype)

            graph_results.append({
                "postgres_id": entity.id,
                "labels": labels,
                "properties": {
                    "postgres_id": entity.id,
                    "case_id": entity.case_id,
                    "document_id": entity.document_id,
                    "page_id": entity.page_id,
                    "page_number": entity.page_number,
                    "name": entity.name,
                    "entity_type": entity.entity_type,
                    "description": entity.description,
                    "confidence": entity.confidence,
                    "graph_sync_pending": pending_id is not None,
                },
                "graph_score": (
                    float(matches) / len(query_terms)
                ),
            })

    graph_results.sort(
        key=lambda item: (
            -item["graph_score"],
            item["postgres_id"] is None,
            item["postgres_id"] or 0,
        )
    )

    return graph_results[:limit]