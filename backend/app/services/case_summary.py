from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Case,
    Contradiction,
    Document,
    DocumentPage,
    Entity,
    Event,
    Claim,
)
from app.schemas.case_summary import (
    CaseSummaryResponse,
    CaseSummaryStatistics,
)


def generate_case_summary(
    db: Session,
    case_id: int,
) -> CaseSummaryResponse | None:
    case = db.get(Case, case_id)

    if case is None:
        return None

    documents_count = db.scalar(
        select(func.count())
        .select_from(Document)
        .where(Document.case_id == case_id)
    ) or 0

    pages_count = db.scalar(
        select(func.count())
        .select_from(DocumentPage)
        .join(
            Document,
            DocumentPage.document_id == Document.id,
        )
        .where(Document.case_id == case_id)
    ) or 0

    entities_count = db.scalar(
        select(func.count())
        .select_from(Entity)
        .where(Entity.case_id == case_id)
    ) or 0

    events_count = db.scalar(
        select(func.count())
        .select_from(Event)
        .where(Event.case_id == case_id)
    ) or 0

    claims_count = db.scalar(
        select(func.count())
        .select_from(Claim)
        .where(Claim.case_id == case_id)
    ) or 0

    contradictions_count = db.scalar(
        select(func.count())
        .select_from(Contradiction)
        .where(Contradiction.case_id == case_id)
    ) or 0

    return CaseSummaryResponse(
        case_id=case.id,
        title=case.title,
        description=case.description,
        case_type=case.case_type,
        jurisdiction=case.jurisdiction,
        case_number=case.case_number,
        status=case.status,
        statistics=CaseSummaryStatistics(
            documents=documents_count,
            pages=pages_count,
            entities=entities_count,
            events=events_count,
            claims=claims_count,
            contradictions=contradictions_count,
        ),
    )