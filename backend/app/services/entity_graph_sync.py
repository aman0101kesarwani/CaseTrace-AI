from datetime import datetime

from app.database.connection import SessionLocal
from app.database.neo4j import get_neo4j_driver
from app.models.entity import Entity
from app.models.entity_graph_sync import EntityGraphSync


ENTITY_LABELS = {
    "PERSON": "Person",
    "ORGANIZATION": "Organization",
    "LOCATION": "Location",
}


def enqueue_entity_graph_sync(db, entity_id):
    queue = db.get(EntityGraphSync, entity_id)

    if queue is None:
        queue = EntityGraphSync(entity_id=entity_id)
        db.add(queue)

    queue.attempts = 0
    queue.last_error = None
    queue.updated_at = datetime.utcnow()


def sync_entity_node(tx, entity, allow_create=False):
    label = ENTITY_LABELS.get(entity.entity_type)

    if label is None:
        raise ValueError("Unsupported entity type")

    records = list(tx.run(
        """
        MATCH (e:Entity {postgres_id: $entity_id})
        RETURN
            elementId(e) AS node_id,
            e.case_id AS case_id
        """,
        entity_id=entity.id,
    ))

    if len(records) > 1:
        raise RuntimeError("Duplicate graph entity identity")

    if records:
        if records[0]["case_id"] != entity.case_id:
            raise RuntimeError("Graph entity case mismatch")

    elif not allow_create:
        raise RuntimeError("Graph entity node missing")

    else:
        tx.run(
            """
            CREATE (e:Entity {
                postgres_id: $entity_id,
                case_id: $case_id
            })
            """,
            entity_id=entity.id,
            case_id=entity.case_id,
        ).consume()

    properties = {
        "case_id": entity.case_id,
        "name": entity.name,
        "entity_type": entity.entity_type,
        "description": entity.description,
        "confidence": entity.confidence,
        "document_id": entity.document_id,
        "page_id": entity.page_id,
        "page_number": entity.page_number,
    }

    # Label is selected exclusively from ENTITY_LABELS.
    # No user-provided Cypher identifiers are interpolated.
    query = (
        "MATCH (e:Entity {postgres_id: $entity_id, "
        "case_id: $case_id}) "
        "REMOVE e:Person:Organization:Location "
        "SET e += $properties "
        f"SET e:{label} "
        "RETURN count(e) AS matched"
    )

    result = tx.run(
        query,
        entity_id=entity.id,
        case_id=entity.case_id,
        properties=properties,
    ).single()

    if result is None or result["matched"] != 1:
        raise RuntimeError("Entity graph synchronization mismatch")


def process_entity_graph_sync(entity_id):
    with SessionLocal() as db:
        try:
            entity = (
                db.query(Entity)
                .filter(Entity.id == entity_id)
                .populate_existing()
                .with_for_update()
                .one_or_none()
            )

            if entity is None:
                db.rollback()
                return False

            queue = (
                db.query(EntityGraphSync)
                .filter(EntityGraphSync.entity_id == entity_id)
                .populate_existing()
                .with_for_update()
                .one_or_none()
            )

            if queue is None:
                db.rollback()
                return True

            try:
                with get_neo4j_driver().session() as session:
                    session.execute_write(
                        sync_entity_node,
                        entity,
                        False,
                    )

            except Exception as error:
                queue.attempts += 1
                queue.last_error = type(error).__name__
                queue.updated_at = datetime.utcnow()
                db.commit()
                return False

            db.delete(queue)
            db.commit()
            return True

        except Exception:
            db.rollback()
            raise


def process_pending_entity_graph_sync(limit=10):
    with SessionLocal() as db:
        ids = [
            row[0]
            for row in (
                db.query(EntityGraphSync.entity_id)
                .order_by(
                    EntityGraphSync.updated_at,
                    EntityGraphSync.entity_id,
                )
                .limit(limit)
                .all()
            )
        ]

    return sum(
        bool(process_entity_graph_sync(entity_id))
        for entity_id in ids
    )
