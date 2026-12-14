from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import is_admin
from app.database.connection import get_db
from app.models.case import Case
from app.models.relationship import Relationship
from app.models.relationship_correction import RelationshipCorrection
from app.schemas.relationship_correction import (
    RELATIONSHIP_TYPES,
    RelationshipCorrectionCreate,
    RelationshipCorrectionResponse,
)
from app.services.relationship_graph_sync import (
    enqueue_relationship_graph_sync,
    process_relationship_graph_sync,
)


router = APIRouter(
    prefix="/api/relationships",
    tags=["Relationship Corrections"],
)


@router.patch(
    "/{relationship_id}/correction",
    response_model=RelationshipCorrectionResponse,
)
def correct_relationship(
    relationship_id: int,
    correction: RelationshipCorrectionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    try:
        query = db.query(Relationship).filter(
            Relationship.id == relationship_id
        )

        if not is_admin(current_user):
            query = query.filter(
                Relationship.case_id.in_(
                    db.query(Case.id)
                    .filter(Case.owner_id == current_user.id)
                    .statement
                )
            )

        relationship = query.populate_existing().with_for_update().first()

        if relationship is None:
            raise HTTPException(
                status_code=404,
                detail="Relationship not found",
            )


        field = correction.field_name
        value = correction.corrected_value

        if field not in {"relationship_type", "description"}:
            raise HTTPException(
                status_code=400,
                detail="Invalid relationship correction field",
            )

        if (
            relationship.source_entity_id is None
            or relationship.target_event_id is None
            or relationship.source_event_id is not None
            or relationship.target_entity_id is not None
        ):
            raise HTTPException(
                status_code=400,
                detail="Unsupported relationship endpoints",
            )

        if field == "relationship_type":
            if value not in RELATIONSHIP_TYPES:
                raise HTTPException(
                    status_code=400,
                    detail="Unsupported relationship type",
                )

        elif not value.strip() or len(value) > 10000:
            raise HTTPException(
                status_code=400,
                detail="Description must contain 1 to 10000 characters",
            )

        original_value = getattr(relationship, field)

        if original_value == value:
            raise HTTPException(
                status_code=400,
                detail="Relationship value is unchanged",
            )

        setattr(relationship, field, value)
        corrected_value = value

        record = RelationshipCorrection(
            relationship_id=relationship.id,
            corrected_by=current_user.id,
            field_name=field,
            original_value=original_value,
            corrected_value=corrected_value,
        )

        db.add(record)
        db.flush()
        db.refresh(record)

        response = RelationshipCorrectionResponse.model_validate(
            record
        )

        enqueue_relationship_graph_sync(db, relationship_id)

        db.commit()

    except HTTPException:
        db.rollback()
        raise

    except SQLAlchemyError:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to save relationship correction",
        )

    # PostgreSQL correction and audit are already committed.
    # A graph failure leaves the durable queue entry intact.
    process_relationship_graph_sync(relationship_id)

    return response
