import logging
from datetime import datetime

from app.database.connection import SessionLocal
from app.database.neo4j import get_neo4j_driver
from app.models.document import Document
from app.models.document_graph_sync import DocumentGraphSync


logger = logging.getLogger(__name__)


def enqueue_document_graph_sync(db, document_id: int):
    # The caller must hold the document row lock.
    pending = db.get(DocumentGraphSync, document_id)

    if pending is None:
        pending = DocumentGraphSync(
            document_id=document_id,
            attempts=0,
        )
        db.add(pending)

    pending.updated_at = datetime.utcnow()
    pending.last_error = None
    pending.attempts = 0


def update_existing_graph_node(tx, document):
    result = tx.run(
        """
        MATCH (d:Document {postgres_id: $document_id})
        RETURN count(d) AS matched,
               collect(d.case_id) AS case_ids
        """,
        document_id=document.id,
    ).single()

    if result is None or result["matched"] != 1:
        raise RuntimeError(
            "Expected exactly one existing graph document node"
        )

    if result["case_ids"] != [document.case_id]:
        raise RuntimeError("Graph document case mismatch")

    result = tx.run(
        """
        MATCH (d:Document {
            postgres_id: $document_id,
            case_id: $case_id
        })
        SET d.document_type = $document_type
        RETURN count(d) AS updated
        """,
        document_id=document.id,
        case_id=document.case_id,
        document_type=document.document_type,
    ).single()

    if result is None or result["updated"] != 1:
        raise RuntimeError(
            "Expected exactly one updated graph document node"
        )


def process_document_graph_sync(document_id: int) -> bool:
    try:
        with SessionLocal() as db:
            # Use the same lock order as the correction endpoint.
            document = (
                db.query(Document)
                .filter(Document.id == document_id)
                .with_for_update()
                .first()
            )

            if document is None:
                return True

            pending = (
                db.query(DocumentGraphSync)
                .filter(
                    DocumentGraphSync.document_id == document_id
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
                        document,
                    )

            except Exception as exc:
                pending.attempts += 1
                pending.last_error = type(exc).__name__
                pending.updated_at = datetime.utcnow()

                db.commit()

                logger.warning(
                    "Document graph sync pending for document %s: %s",
                    document_id,
                    type(exc).__name__,
                )

                return False

            db.delete(pending)
            db.commit()

            return True

    except Exception:
        logger.exception(
            "Unable to process document graph sync for %s",
            document_id,
        )

        return False


def retry_pending_document_graph_sync(limit: int = 10):
    with SessionLocal() as db:
        rows = (
            db.query(DocumentGraphSync.document_id)
            .order_by(
                DocumentGraphSync.updated_at,
                DocumentGraphSync.document_id,
            )
            .limit(limit)
            .all()
        )

        ids = [row[0] for row in rows]

    succeeded = 0
    failed = 0

    for document_id in ids:
        if process_document_graph_sync(document_id):
            succeeded += 1
        else:
            failed += 1

    return {
        "processed": len(ids),
        "succeeded": succeeded,
        "failed": failed,
    }
