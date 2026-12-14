import logging
from datetime import datetime

from app.database.connection import SessionLocal
from app.database.neo4j import get_neo4j_driver
from app.models.relationship import Relationship
from app.models.relationship_graph_sync import RelationshipGraphSync


logger = logging.getLogger(__name__)


def enqueue_relationship_graph_sync(db, relationship_id: int):
    # The caller must hold the relationship row lock.
    pending = db.get(RelationshipGraphSync, relationship_id)

    if pending is None:
        pending = RelationshipGraphSync(
            relationship_id=relationship_id,
            attempts=0,
        )
        db.add(pending)

    pending.updated_at = datetime.utcnow()
    pending.last_error = None
    pending.attempts = 0



SUPPORTED_TYPES = {
    "INVOLVED_IN",
    "ASSOCIATED_WITH",
}


def sync_relationship_edge(
    tx,
    relationship,
    allow_create=False,
):
    relationship_type = relationship.relationship_type

    if relationship_type not in SUPPORTED_TYPES:
        raise RuntimeError("Unsupported relationship type")

    if (
        relationship.source_entity_id is None
        or relationship.target_event_id is None
        or relationship.target_entity_id is not None
        or relationship.source_event_id is not None
    ):
        raise RuntimeError("Unsupported relationship endpoints")

    params = {
        "relationship_id": relationship.id,
        "case_id": relationship.case_id,
        "source_id": relationship.source_entity_id,
        "target_id": relationship.target_event_id,
    }

    sources = tx.run(
        """
        MATCH (n:Entity {postgres_id: $source_id})
        RETURN elementId(n) AS id, n.case_id AS case_id
        """,
        **params,
    ).data()

    targets = tx.run(
        """
        MATCH (n:Event {postgres_id: $target_id})
        RETURN elementId(n) AS id, n.case_id AS case_id
        """,
        **params,
    ).data()

    if len(sources) != 1 or len(targets) != 1:
        raise RuntimeError("Missing or ambiguous graph endpoints")

    if (
        sources[0]["case_id"] != relationship.case_id
        or targets[0]["case_id"] != relationship.case_id
    ):
        raise RuntimeError("Graph endpoint case mismatch")

    params["source_graph_id"] = sources[0]["id"]
    params["target_graph_id"] = targets[0]["id"]

    edges = tx.run(
        """
        MATCH (s)-[r]->(t)
        WHERE r.postgres_id = $relationship_id
          AND type(r) IN ['INVOLVED_IN', 'ASSOCIATED_WITH']
        RETURN elementId(r) AS id,
               elementId(s) AS source,
               elementId(t) AS target,
               type(r) AS type,
               properties(r) AS properties
        """,
        **params,
    ).data()

    if len(edges) > 1:
        raise RuntimeError("Ambiguous graph relationship identity")

    if not edges and not allow_create:
        raise RuntimeError("Existing graph relationship missing")

    properties = {}

    if edges:
        edge = edges[0]

        if (
            edge["source"] != params["source_graph_id"]
            or edge["target"] != params["target_graph_id"]
            or edge["properties"].get("case_id")
                != relationship.case_id
        ):
            raise RuntimeError("Graph relationship identity mismatch")

        properties.update(edge["properties"])

    properties.update({
        "postgres_id": relationship.id,
        "case_id": relationship.case_id,
        "description": relationship.description,
        "confidence": relationship.confidence,
        "source_document_id": relationship.source_document_id,
        "source_page_id": relationship.source_page_id,
    })

    params["properties"] = {
        key: value
        for key, value in properties.items()
        if value is not None
    }

    if edges and edges[0]["type"] == relationship_type:
        params["edge_id"] = edges[0]["id"]

        record = tx.run(
            """
            MATCH ()-[r]->()
            WHERE elementId(r) = $edge_id
            SET r = $properties
            RETURN count(r) AS updated
            """,
            **params,
        ).single()

    else:
        if edges:
            params["edge_id"] = edges[0]["id"]

            deleted = tx.run(
                """
                MATCH ()-[r]->()
                WHERE elementId(r) = $edge_id
                DELETE r
                RETURN count(*) AS deleted
                """,
                **params,
            ).single()

            if deleted is None or deleted["deleted"] != 1:
                raise RuntimeError("Graph edge replacement failed")

        # Type is restricted to the fixed allowlist above.
        query = (
            "MATCH (s:Entity), (t:Event) "
            "WHERE elementId(s) = $source_graph_id "
            "AND elementId(t) = $target_graph_id "
            f"CREATE (s)-[r:{relationship_type}]->(t) "
            "SET r = $properties "
            "RETURN count(r) AS updated"
        )

        record = tx.run(query, **params).single()

    if record is None or record["updated"] != 1:
        raise RuntimeError("Expected exactly one graph edge update")


def update_existing_graph_node(tx, relationship):
    sync_relationship_edge(
        tx,
        relationship,
        allow_create=False,
    )


def process_relationship_graph_sync(relationship_id: int) -> bool:
    try:
        with SessionLocal() as db:
            # Use the same lock order as the correction endpoint.
            relationship = (
                db.query(Relationship)
                .filter(Relationship.id == relationship_id)
                .populate_existing()
                .with_for_update()
                .first()
            )

            if relationship is None:
                return True

            pending = (
                db.query(RelationshipGraphSync)
                .filter(
                    RelationshipGraphSync.relationship_id == relationship_id
                )
                .with_for_update()
                .first()
            )

            if pending is None:
                return True

            try:
                driver = get_neo4j_driver()

                with driver.session() as session:
                    session.execute_write(
                        update_existing_graph_node,
                        relationship,
                    )

            except Exception as exc:
                pending.attempts += 1
                pending.last_error = type(exc).__name__
                pending.updated_at = datetime.utcnow()

                db.commit()

                logger.warning(
                    "Relationship graph sync pending for relationship %s: %s",
                    relationship_id,
                    type(exc).__name__,
                )

                return False

            db.delete(pending)
            db.commit()

            return True

    except Exception:
        logger.exception(
            "Unable to process relationship graph sync for %s",
            relationship_id,
        )

        return False


def retry_pending_relationship_graph_sync(limit: int = 10):
    with SessionLocal() as db:
        rows = (
            db.query(RelationshipGraphSync.relationship_id)
            .order_by(
                RelationshipGraphSync.updated_at,
                RelationshipGraphSync.relationship_id,
            )
            .limit(limit)
            .all()
        )

        ids = [row[0] for row in rows]

    succeeded = 0
    failed = 0

    for relationship_id in ids:
        if process_relationship_graph_sync(relationship_id):
            succeeded += 1
        else:
            failed += 1

    return {
        "processed": len(ids),
        "succeeded": succeeded,
        "failed": failed,
    }
