from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.database.connection import get_db
from app.models import Case, User
from app.models.claim import Claim


def is_admin(user: User) -> bool:
    return user.role == "ADMIN"


def require_admin(
    current_user: User = Depends(get_current_user),
) -> User:
    if not is_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access required",
        )

    return current_user


def scope_cases(statement, current_user: User):
    if is_admin(current_user):
        return statement

    return statement.where(
        Case.owner_id == current_user.id
    )


def require_case_access(
    case_id: int,
    db: Session,
    current_user: User,
) -> Case:
    case = db.scalar(
        scope_cases(
            select(Case).where(Case.id == case_id),
            current_user,
        )
    )

    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Case not found",
        )

    return case


def get_authorized_case(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Case:
    return require_case_access(
        case_id,
        db,
        current_user,
    )


def require_claim_access(
    claim_id: int,
    db: Session,
    current_user: User,
) -> Claim:
    accessible_case_ids = scope_cases(
        select(Case.id),
        current_user,
    )

    claim = db.scalar(
        select(Claim).where(
            Claim.id == claim_id,
            Claim.case_id.in_(accessible_case_ids),
        )
    )

    if claim is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Claim not found",
        )

    return claim
