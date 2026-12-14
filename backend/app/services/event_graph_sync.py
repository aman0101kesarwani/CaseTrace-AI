import logging
from datetime import datetime

from app.database.connection import SessionLocal
from app.database.neo4j import get_neo4j_driver
from app.models.event import Event
from app.models.event_graph_sync import EventGraphSync


logger = logging.getLogger(__name__)


def enqueue_event_graph_sync(db, event_id: int):
    # Caller already holds the PostgreSQL event row lock.

    pending = db.get(EventGraphSync, event_id)

    if pending is None:
        pending = EventGraphSync(
            event_id=event_id,
            attempts=0,
        )
        db.add(pending)

    pending.updated_at = datetime.utcnow()
    pending.last_error = None
    pending.attempts = 0


def update_existing_graph_node(tx, event):
    result = tx.run(
        """
        MATCH (e:Event {postgres_id: $event_id})
        RETURN count(e) AS matched
        """,
        event_id=event.id,
    ).single()

    if result is None or result["matched"] != 1:
        raise RuntimeError(
            "Expected exactly one existing graph event node"
        )

    result = tx.run(
        """
        MATCH (e:Event {postgres_id: $event_id})
        SET e.event_date = $event_date,
            e.event_type = $event_type,
            e.description = $description
        RETURN count(e) AS updated
        """,
        event_id=event.id,
        event_date=(
            event.event_date.isoformat()
            if event.event_date is not None
            else None
        ),
        event_type=event.event_type,
        description=event.description,
    ).single()

    if result is None or result["updated"] != 1:
        raise RuntimeError(
            "Expected exactly one updated graph event node"
        )


def process_event_graph_sync(event_id: int) -> bool:
    try:
        with SessionLocal() as db:
            # Always lock the event before its pending sync record.
            # This matches the correction transaction lock order.

            event = (
                db.query(Event)
                .filter(Event.id == event_id)
                .with_for_update()
                .first()
            )

            if event is None:
                return True

            pending = (
                db.query(EventGraphSync)
                .filter(EventGraphSync.event_id == event_id)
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
                        event,
                    )

            except Exception as exc:
                pending.attempts += 1
                pending.last_error = type(exc).__name__
                pending.updated_at = datetime.utcnow()

                db.commit()

                logger.exception(
                    "Event graph sync pending for event %s",
                    event_id,
                )

                return False

            db.delete(pending)
            db.commit()

            return True

    except Exception:
        logger.exception(
            "Unable to process event graph sync for event %s",
            event_id,
        )

        return False


def retry_pending_event_graph_sync(limit: int = 100):
    with SessionLocal() as db:
        rows = (
            db.query(EventGraphSync.event_id)
            .order_by(EventGraphSync.updated_at)
            .limit(limit)
            .all()
        )

        event_ids = [row[0] for row in rows]

    succeeded = 0
    failed = 0

    for event_id in event_ids:
        if process_event_graph_sync(event_id):
            succeeded += 1
        else:
            failed += 1

    return {
        "processed": len(event_ids),
        "succeeded": succeeded,
        "failed": failed,
    }
