import math

from sqlalchemy.orm import Session

from app.models.claim import Claim
from app.models.evidence import Evidence
from app.services.claim_revision import (
    ClaimRevisionSnapshot,
    resolve_verification_claim,
    enqueue_claim_graph_sync,
)
from app.services.evidence_mapping import create_evidence_mapping


def persist_claim_verification(
    db: Session,
    case_id: int,
    claim_text: str,
    status: str,
    confidence: float,
    reason: str,
    sources: list[dict],
    relevance_score_key: str = "similarity",
    *,
    snapshot: ClaimRevisionSnapshot,
) -> Claim:

    try:

        if (
            snapshot.case_id != case_id
            or snapshot.claim_text != claim_text
        ):
            raise ValueError("Verification snapshot mismatch.")

        if status not in {
            "SUPPORTED",
            "CONTRADICTED",
            "INSUFFICIENT",
        }:
            raise ValueError("Invalid verification status.")

        if not math.isfinite(confidence) or not 0 <= confidence <= 1:
            raise ValueError("Invalid verification confidence.")

        claim = resolve_verification_claim(
            db,
            snapshot,
        )

        current_chunk_ids = set()

        for source in sources:

            chunk_id = source["id"]

            if chunk_id in current_chunk_ids:
                continue

            current_chunk_ids.add(chunk_id)

            create_evidence_mapping(
                db=db,
                claim_id=claim.id,
                claim_revision=claim.revision,
                document_chunk_id=chunk_id,
                relevance_score=source.get(
                    relevance_score_key,
                    source.get("similarity"),
                ),
                evidence_type="RELEVANT",
            )

        # Replace obsolete mappings for this revision only.
        # Historical revisions are never deleted here.
        obsolete = db.query(Evidence).filter(
            Evidence.claim_id == claim.id,
            Evidence.claim_revision == claim.revision,
        )

        if current_chunk_ids:
            obsolete = obsolete.filter(
                ~Evidence.document_chunk_id.in_(
                    current_chunk_ids
                )
            )

        obsolete.delete(synchronize_session=False)

        claim.status = status
        claim.confidence = confidence
        claim.reason = reason

        enqueue_claim_graph_sync(db, claim.id)

        db.flush()

        # Capture this transaction's result before releasing
        # the row lock. Do not reload a potentially newer
        # claim revision after commit.
        db.refresh(claim)
        db.expunge(claim)
        db.commit()

        return claim

    except Exception:

        db.rollback()
        raise
