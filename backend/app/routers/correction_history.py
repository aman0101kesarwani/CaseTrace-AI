from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import require_case_access
from app.database.connection import get_db
from app.models.user import User
from app.schemas.correction_history import (
    CorrectionHistoryResponse,
    CorrectionOrder,
    CorrectionResourceType,
)
from app.services.correction_history import (
    get_correction_history,
)


router = APIRouter(
    prefix="/api/cases",
    tags=["Correction History"],
)


@router.get(
    "/{case_id}/corrections",
    response_model=CorrectionHistoryResponse,
)
def list_case_corrections(
    case_id: Annotated[
        int,
        Path(ge=1, le=2147483647),
    ],
    resource_type: CorrectionResourceType | None = None,
    field_name: Annotated[
        str | None,
        Query(min_length=1, max_length=100),
    ] = None,
    page: Annotated[
        int,
        Query(ge=1, le=1000000),
    ] = 1,
    page_size: Annotated[
        int,
        Query(ge=1, le=100),
    ] = 20,
    order: CorrectionOrder = "desc",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_case_access(
        case_id,
        db,
        current_user,
    )

    return get_correction_history(
        db,
        case_id=case_id,
        actor_id=current_user.id,
        resource_type=resource_type,
        field_name=field_name,
        page=page,
        page_size=page_size,
        order=order,
    )