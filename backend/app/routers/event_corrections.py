import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import is_admin
from app.models.case import Case
from app.database.connection import get_db
from app.services.event_graph_sync import (
    enqueue_event_graph_sync,
    process_event_graph_sync,
)
from app.models.event import Event
from app.models.event_correction import EventCorrection
from app.schemas.event_correction import (
    EventCorrectionCreate,
    EventCorrectionBatchCreate,
    EventCorrectionResponse,
)


router = APIRouter(
    prefix="/api/events",
    tags=["Event Corrections"],
)


def validate_event_correction(
    event: Event,
    correction: EventCorrectionCreate,
):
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
            if not re.fullmatch(
                r"[0-9]{4}-[0-9]{2}-[0-9]{2}",
                corrected_value,
            ):
                raise HTTPException(
                    status_code=400,
                    detail="Invalid event date. Use YYYY-MM-DD format.",
                )

            try:
                corrected_value = date.fromisoformat(corrected_value)
            except ValueError:
                raise HTTPException(
                    status_code=400,
                    detail="Invalid calendar date.",
                )

    elif correction.field_name == "event_type":
        if corrected_value is not None:
            corrected_value = corrected_value.strip()

            if not corrected_value:
                raise HTTPException(
                    status_code=400,
                    detail="Event type cannot be empty.",
                )

            if len(corrected_value) > 100:
                raise HTTPException(
                    status_code=400,
                    detail="Event type cannot exceed 100 characters.",
                )

    elif correction.field_name == "description":
        if corrected_value is None or not corrected_value.strip():
            raise HTTPException(
                status_code=400,
                detail="Event description cannot be empty.",
            )

        corrected_value = corrected_value.strip()

    if original_value == corrected_value:
        raise HTTPException(
            status_code=400,
            detail="Corrected value is the same as the current value",
        )

    return original_value, corrected_value


def serialize_correction_value(value):
    if isinstance(value, date):
        return value.isoformat()

    return value


def apply_event_corrections(
    event_id: int,
    corrections: list[EventCorrectionCreate],
    db: Session,
    current_user,
):
    query = db.query(Event).filter(
        Event.id == event_id
    )

    if not is_admin(current_user):
        query = query.filter(
            Event.case_id.in_(
                db.query(Case.id)
                .filter(Case.owner_id == current_user.id)
                .statement
            )
        )

    event = query.with_for_update().first()

    if event is None:
        raise HTTPException(
            status_code=404,
            detail="Event not found",
        )

    if not corrections:
        raise HTTPException(
            status_code=400,
            detail="At least one correction is required",
        )

    seen_fields = set()
    validated = []

    # Validate every field before modifying the event.

    for correction in corrections:
        if correction.field_name in seen_fields:
            raise HTTPException(
                status_code=400,
                detail="Duplicate event correction field",
            )

        seen_fields.add(correction.field_name)

        original_value, corrected_value = (
            validate_event_correction(event, correction)
        )

        validated.append(
            (
                correction.field_name,
                original_value,
                corrected_value,
            )
        )

    records = []

    try:
        for field_name, original_value, corrected_value in validated:
            setattr(event, field_name, corrected_value)

            record = EventCorrection(
                event_id=event.id,
                corrected_by=current_user.id,
                field_name=field_name,
                original_value=serialize_correction_value(
                    original_value
                ),
                corrected_value=serialize_correction_value(
                    corrected_value
                ),
            )

            db.add(record)
            records.append(record)

        db.flush()

        for record in records:
            db.refresh(record)

        responses = [
            EventCorrectionResponse.model_validate(record)
            for record in records
        ]

        enqueue_event_graph_sync(db, event_id)

        db.commit()

    except SQLAlchemyError:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to save event corrections.",
        )

    process_event_graph_sync(event_id)

    return responses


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
    responses = apply_event_corrections(
        event_id,
        [correction],
        db,
        current_user,
    )

    return responses[0]


@router.patch(
    "/{event_id}/corrections",
    response_model=list[EventCorrectionResponse],
)
def correct_events(
    event_id: int,
    payload: EventCorrectionBatchCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return apply_event_corrections(
        event_id,
        payload.corrections,
        db,
        current_user,
    )
