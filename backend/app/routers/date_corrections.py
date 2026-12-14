import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import is_admin
from app.database.connection import get_db
from app.models.case import Case
from app.models.extracted_date import ExtractedDate
from app.models.date_correction import DateCorrection
from app.schemas.date_correction import (
    DateCorrectionCreate,
    DateCorrectionResponse,
)


router = APIRouter(
    prefix="/api/dates",
    tags=["Date Corrections"],
)


@router.patch(
    "/{date_id}/correction",
    response_model=DateCorrectionResponse,
)
def correct_date(
    date_id: int,
    correction: DateCorrectionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    query = db.query(ExtractedDate).filter(
        ExtractedDate.id == date_id
    )

    if not is_admin(current_user):
        query = query.filter(
            ExtractedDate.case_id.in_(
                db.query(Case.id)
                .filter(Case.owner_id == current_user.id)
                .statement
            )
        )

    try:
        extracted_date = query.with_for_update().first()

        if extracted_date is None:
            raise HTTPException(
                status_code=404,
                detail="Extracted date not found",
            )

        if correction.field_name != "normalized_date":
            raise HTTPException(
                status_code=400,
                detail="Only normalized_date can be corrected",
            )

        value = correction.corrected_value

        if not re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}",
            value,
        ):
            raise HTTPException(
                status_code=400,
                detail="Use YYYY-MM-DD date format",
            )

        try:
            corrected_date = date.fromisoformat(value)
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail="Invalid calendar date",
            )

        original_date = extracted_date.normalized_date

        if original_date == corrected_date:
            raise HTTPException(
                status_code=400,
                detail="Corrected value is the same as the current value",
            )

        extracted_date.normalized_date = corrected_date

        record = DateCorrection(
            extracted_date_id=extracted_date.id,
            corrected_by=current_user.id,
            field_name="normalized_date",
            original_value=original_date.isoformat(),
            corrected_value=corrected_date.isoformat(),
        )

        db.add(record)
        db.flush()
        db.refresh(record)

        response = DateCorrectionResponse.model_validate(record)

        db.commit()

        return response

    except HTTPException:
        db.rollback()
        raise

    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to save date correction",
        )