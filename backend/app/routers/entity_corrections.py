import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import is_admin
from app.database.connection import get_db
from app.models.case import Case
from app.models.entity import Entity
from app.models.entity_correction import EntityCorrection
from app.models.user import User

from app.schemas.entity_correction import (
    EntityCorrectionCreate,
    EntityCorrectionBatchCreate,
    EntityCorrectionResponse,
    EntityCorrectionBatchResponse,
)

from app.services.entity_graph_sync import (
    ENTITY_LABELS,
    enqueue_entity_graph_sync,
    process_entity_graph_sync,
)


logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/entities",
    tags=["Entity Corrections"],
)


def normalize_entity_value(field, value):
    if field not in {"name", "entity_type", "description"}:
        raise HTTPException(400, "Invalid entity correction field")

    if value is not None:
        if not isinstance(value, str) or "\x00" in value:
            raise HTTPException(400, "Invalid correction value")

        value = value.strip()

    if field == "name":
        if not value or len(value) > 255:
            raise HTTPException(
                400,
                "Entity name must contain 1 to 255 characters",
            )

    elif field == "entity_type":
        if value not in ENTITY_LABELS:
            raise HTTPException(400, "Invalid entity type")

    elif field == "description":
        if value is not None and len(value) > 10000:
            raise HTTPException(400, "Description is too long")

        if value == "":
            value = None

    return value


def get_authorized_entity(db, entity_id, current_user, lock=False):
    query = db.query(Entity).filter(Entity.id == entity_id)

    if not is_admin(current_user):
        query = query.filter(
            Entity.case_id.in_(
                db.query(Case.id)
                .filter(Case.owner_id == current_user.id)
                .statement
            )
        )

    entity = query.one_or_none()

    if entity is None:
        raise HTTPException(404, "Entity not found")

    if not lock:
        return entity

    # Parent case first, followed by actor and entity.
    case = (
        db.query(Case)
        .filter(Case.id == entity.case_id)
        .populate_existing()
        .with_for_update()
        .one_or_none()
    )

    actor = (
        db.query(User)
        .filter(User.id == current_user.id)
        .populate_existing()
        .with_for_update(read=True)
        .one_or_none()
    )

    if actor is None:
        raise HTTPException(401, "User not found")

    if case is None or (
        not is_admin(actor) and case.owner_id != actor.id
    ):
        raise HTTPException(404, "Entity not found")

    entity = (
        db.query(Entity)
        .filter(
            Entity.id == entity_id,
            Entity.case_id == case.id,
        )
        .populate_existing()
        .with_for_update()
        .one_or_none()
    )

    if entity is None:
        raise HTTPException(404, "Entity not found")

    return entity


def apply_entity_corrections(
    db,
    entity_id,
    corrections,
    current_user,
):
    try:
        entity = get_authorized_entity(
            db,
            entity_id,
            current_user,
            lock=True,
        )

        normalized = {}

        for correction in corrections:
            field = correction.field_name

            if field in normalized:
                raise HTTPException(
                    400,
                    "Duplicate correction field",
                )

            normalized[field] = normalize_entity_value(
                field,
                correction.corrected_value,
            )

        # Validate the complete request before changing any row.
        for field, value in normalized.items():
            if getattr(entity, field) == value:
                raise HTTPException(
                    400,
                    f"Unchanged entity field: {field}",
                )

        records = []

        for field, value in normalized.items():
            record = EntityCorrection(
                entity_id=entity.id,
                corrected_by=current_user.id,
                field_name=field,
                original_value=getattr(entity, field),
                corrected_value=value,
            )

            setattr(entity, field, value)

            db.add(record)
            records.append(record)

        enqueue_entity_graph_sync(db, entity.id)

        db.flush()

        responses = [
            EntityCorrectionResponse.model_validate(record)
            for record in records
        ]

        db.commit()

    except Exception:
        db.rollback()
        raise

    # A graph failure must not turn a committed correction
    # into an apparent failed correction.
    try:
        process_entity_graph_sync(entity_id)

    except Exception:
        logger.exception(
            "Immediate entity graph synchronization failed"
        )

    return responses


@router.patch(
    "/{entity_id}/correction",
    response_model=EntityCorrectionResponse,
)
def correct_entity(
    entity_id: int,
    correction: EntityCorrectionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return apply_entity_corrections(
        db,
        entity_id,
        [correction],
        current_user,
    )[0]


@router.patch(
    "/{entity_id}/corrections",
    response_model=EntityCorrectionBatchResponse,
)
def correct_entity_batch(
    entity_id: int,
    correction: EntityCorrectionBatchCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    return EntityCorrectionBatchResponse(
        entity_id=entity_id,
        corrections=apply_entity_corrections(
            db,
            entity_id,
            correction.corrections,
            current_user,
        ),
    )


@router.get(
    "/{entity_id}/corrections",
    response_model=list[EntityCorrectionResponse],
)
def get_entity_corrections(
    entity_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    get_authorized_entity(
        db,
        entity_id,
        current_user,
    )

    return (
        db.query(EntityCorrection)
        .filter(EntityCorrection.entity_id == entity_id)
        .order_by(
            EntityCorrection.corrected_at.desc(),
            EntityCorrection.id.desc(),
        )
        .all()
    )
