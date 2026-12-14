from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import require_case_access
from app.database.connection import get_db
from app.models import Event
from app.schemas.document import EventResponse


router = APIRouter(
    prefix="/api/cases/{case_id}/events",
    tags=["Events"],
)


@router.get(
    "",
    response_model=list[EventResponse],
)
def list_case_events(
    case_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    require_case_access(
        case_id,
        db,
        current_user,
    )

    events = db.scalars(
        select(Event)
        .where(Event.case_id == case_id)
        .order_by(Event.event_date)
    ).all()

    return list(events)