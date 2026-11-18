from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.database.connection import get_db
from app.database.neo4j import get_neo4j_driver
from app.models.event import Event
from app.models.event_correction import EventCorrection
from app.schemas.event_correction import (
    EventCorrectionCreate,
    EventCorrectionResponse,
)


router = APIRouter(
    prefix="/api/events",
    tags=["Event Corrections"],
)


@router.patch(
    "/{event_id}/correction",
    response_model=EventCorrectionResponse,
)
def correct_event(
    event_id: int,
    correction: EventCorrectionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    event = db.query(Event).filter(Event.id == event_id).first()

    if event is None:
        raise HTTPException(
            status_code=404,
            detail="Event not found",
        )

    allowed_fields = {
        "event_date",
        "event_type",
        "description",
    }

    if correction.field_name not in allowed_fields:
        raise HTTPException(
            status_code=400,
            detail="Invalid event correction field",
        )

    original_value = getattr(event, correction.field_name)

    corrected_value = correction.corrected_value

    if correction.field_name == "event_date":
        if corrected_value is not None:
            try:
                corrected_value = date.fromisoformat(corrected_value)
            except ValueError:
                raise HTTPException(
                    status_code=400,
                    detail="Invalid event date. Use YYYY-MM-DD format.",
                )

    if original_value == corrected_value:
        raise HTTPException(
            status_code=400,
            detail="Corrected value is the same as the current value",
        )

    setattr(
        event,
        correction.field_name,
        corrected_value,
    )

    correction_record = EventCorrection(
        event_id=event.id,
        corrected_by=current_user.id,
        field_name=correction.field_name,
        original_value=(
            original_value.isoformat()
            if isinstance(original_value, date)
            else original_value
        ),
        corrected_value=(
            corrected_value.isoformat()
            if isinstance(corrected_value, date)
            else corrected_value
        ),
    )

    db.add(correction_record)
    db.commit()
    db.refresh(correction_record)

    driver = get_neo4j_driver()

    with driver.session() as session:
        session.run(
            """
            MATCH (e:Event {postgres_id: $event_id})
            SET e.case_id = $case_id,
                e.document_id = $document_id,
                e.page_id = $page_id,
                e.page_number = $page_number,
                e.event_date = $event_date,
                e.event_type = $event_type,
                e.description = $description,
                e.confidence = $confidence,
                e.created_at = $created_at
            """,
            event_id=event.id,
            case_id=event.case_id,
            document_id=event.document_id,
            page_id=event.page_id,
            page_number=event.page_number,
            event_date=(
                event.event_date.isoformat()
                if event.event_date
                else None
            ),
            event_type=event.event_type,
            description=event.description,
            confidence=event.confidence,
            created_at=(
                event.created_at.isoformat()
                if event.created_at
                else None
            ),
        )


    return correction_record
