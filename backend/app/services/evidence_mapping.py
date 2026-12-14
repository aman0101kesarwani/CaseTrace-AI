from sqlalchemy.orm import Session

from app.models.claim import Claim
from app.models.document import Document, DocumentPage
from app.models.document_chunk import DocumentChunk
from app.models.evidence import Evidence


def create_evidence_mapping(
    db: Session,
    claim_id: int,
    document_chunk_id: int,
    relevance_score: float | None = None,
    evidence_type: str = "RELEVANT",
    *,
    claim_revision: int,
) -> Evidence:

    claim = (
        db.query(Claim)
        .filter(Claim.id == claim_id)
        .populate_existing()
        .with_for_update()
        .first()
    )

    if claim is None:
        raise ValueError("Claim not found.")

    if claim.revision != claim_revision:
        raise ValueError("Claim revision changed.")

    chunk = (
        db.query(DocumentChunk)
        .join(
            Document,
            Document.id == DocumentChunk.document_id,
        )
        .join(
            DocumentPage,
            DocumentPage.id == DocumentChunk.page_id,
        )
        .filter(
            DocumentChunk.id == document_chunk_id,
            Document.case_id == claim.case_id,
            DocumentPage.document_id == Document.id,
        )
        .first()
    )

    if chunk is None:
        raise ValueError(
            "Evidence chunk does not belong to the claim case."
        )

    existing = (
        db.query(Evidence)
        .filter(
            Evidence.claim_id == claim_id,
            Evidence.claim_revision == claim_revision,
            Evidence.document_chunk_id == document_chunk_id,
        )
        .first()
    )

    if existing is not None:

        existing.relevance_score = relevance_score
        existing.evidence_type = evidence_type

        return existing

    evidence = Evidence(
        claim_id=claim_id,
        claim_revision=claim_revision,
        document_chunk_id=document_chunk_id,
        relevance_score=relevance_score,
        evidence_type=evidence_type,
    )

    db.add(evidence)
    db.flush()

    # Transaction ownership belongs to the caller.
    return evidence
