from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models import Case, Document, User
from app.auth_dependencies import get_current_user
from app.authorization import is_admin, scope_cases


router = APIRouter(
    prefix="/dashboard",
    tags=["Dashboard"],
)


@router.get("/stats")
def dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    accessible_case_ids = scope_cases(
        select(Case.id),
        current_user,
    )

    total_cases = db.scalar(
        scope_cases(
            select(func.count()).select_from(Case),
            current_user,
        )
    ) or 0

    total_documents = db.scalar(
        select(func.count())
        .select_from(Document)
        .where(Document.case_id.in_(accessible_case_ids))
    ) or 0

    ongoing = db.scalar(
        scope_cases(
            select(func.count())
            .select_from(Case)
            .where(Case.status.in_(["ACTIVE", "ONGOING"])),
            current_user,
        )
    ) or 0

    case_types = db.execute(
        scope_cases(
            select(Case.case_type, func.count()),
            current_user,
        ).group_by(Case.case_type)
    ).all()

    cases_count_by_type = {
        (case_type or "Unclassified"): count
        for case_type, count in case_types
    }

    total_users = (
        db.scalar(
            select(func.count()).select_from(User)
        ) or 0
    ) if is_admin(current_user) else 1

    return {
        "total_cases": total_cases,
        "total_documents": total_documents,
        "total_ongoing_cases": ongoing,
        "total_users": total_users,
        "cases_count_by_type": cases_count_by_type,
    }
