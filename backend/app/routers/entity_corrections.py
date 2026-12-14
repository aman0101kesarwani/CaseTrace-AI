from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import is_admin
from app.models.case import Case
from app.database.connection import get_db
from app.database.neo4j import get_neo4j_driver
from app.models.entity import Entity
from app.models.entity_correction import EntityCorrection
from app.schemas.entity_correction import (
    EntityCorrectionCreate,
    EntityCorrectionResponse,
)


router = APIRouter(
    prefix="/api/entities",
    tags=["Entity Corrections"],
)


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
    query = db.query(Entity).filter(
        Entity.id == entity_id
    )

    if not is_admin(current_user):
        query = query.filter(
            Entity.case_id.in_(
                db.query(Case.id)
                .filter(Case.owner_id == current_user.id)
                .statement
            )
        )

    entity = query.first()

    if entity is None:
        raise HTTPException(
            status_code=404,
            detail="Entity not found",
        )

    allowed_fields = {
        "name",
        "entity_type",
        "description",
    }

    if correction.field_name not in allowed_fields:
        raise HTTPException(
            status_code=400,
            detail="Invalid entity correction field",
        )

    original_value = getattr(entity, correction.field_name)

    setattr(
        entity,
        correction.field_name,
        correction.corrected_value,
    )

    correction_record = EntityCorrection(
        entity_id=entity.id,
        corrected_by=current_user.id,
        field_name=correction.field_name,
        original_value=original_value,
        corrected_value=correction.corrected_value,
    )

    db.add(correction_record)
    db.commit()
    db.refresh(correction_record)

    driver = get_neo4j_driver()

    with driver.session() as session:
        session.run(
            """
            MATCH (e:Entity {postgres_id: $entity_id})
            REMOVE e:Person
            REMOVE e:Organization
            REMOVE e:Location
            SET e.name = $name,
                e.entity_type = $entity_type,
                e.description = $description
            """,
            entity_id=entity.id,
            name=entity.name,
            entity_type=entity.entity_type,
            description=entity.description,
        )

        entity_type = entity.entity_type.upper()

        if entity_type == "PERSON":
            session.run(
                """
                MATCH (e:Entity {postgres_id: $entity_id})
                SET e:Person
                """,
                entity_id=entity.id,
            )

        elif entity_type == "ORGANIZATION":
            session.run(
                """
                MATCH (e:Entity {postgres_id: $entity_id})
                SET e:Organization
                """,
                entity_id=entity.id,
            )

        elif entity_type == "LOCATION":
            session.run(
                """
                MATCH (e:Entity {postgres_id: $entity_id})
                SET e:Location
                """,
                entity_id=entity.id,
            )

    return correction_record