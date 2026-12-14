from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database.connection import get_db
from app.models import Case, User
from app.schemas.case import CaseCreate, CaseResponse, CaseUpdate
from app.auth_dependencies import get_current_user
from app.authorization import (
    require_case_access,
    scope_cases,
)
from app.schemas.case_summary import CaseSummaryResponse
from app.services.case_summary import generate_case_summary

router = APIRouter(
    prefix="/cases",
    tags=["Cases"],
    dependencies=[Depends(get_current_user)],
)

@router.post("", response_model=CaseResponse, status_code=status.HTTP_201_CREATED)
def create_case(
    payload: CaseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    case = Case(
        **payload.model_dump(),
        owner_id=current_user.id,
    )
    db.add(case)
    db.commit()
    db.refresh(case)
    return case

@router.get("", response_model=list[CaseResponse])
def list_cases(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    statement = scope_cases(
        select(Case),
        current_user,
    ).order_by(Case.created_at.desc())

    return list(db.scalars(statement).all())

@router.get(
    "/{case_id}/summary",
    response_model=CaseSummaryResponse,
)
def get_case_summary(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_case_access(case_id, db, current_user)

    summary = generate_case_summary(
        db=db,
        case_id=case_id,
    )

    if summary is None:
        raise HTTPException(
            status_code=404,
            detail="Case not found",
        )

    return summary

@router.get("/{case_id}", response_model=CaseResponse)
def get_case(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return require_case_access(
        case_id, db, current_user
    )

@router.put("/{case_id}", response_model=CaseResponse)
def update_case(
    case_id: int,
    payload: CaseUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    case = require_case_access(
        case_id, db, current_user
    )
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(case, key, value)
    db.commit()
    db.refresh(case)
    return case

@router.delete("/{case_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_case(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    case = require_case_access(
        case_id, db, current_user
    )
    db.delete(case)
    db.commit()
