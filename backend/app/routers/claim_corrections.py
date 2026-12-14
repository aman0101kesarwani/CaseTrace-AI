from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import is_admin
from app.database.connection import get_db
from app.models.case import Case
from app.models.claim import Claim
from app.models.claim_correction import ClaimCorrection
from app.models.claim_graph_sync import ClaimGraphSync
from app.schemas.claim_correction import (
    ClaimCorrectionCreate,
    ClaimCorrectionResponse,
)


router = APIRouter(
    prefix="/api/claims",
    tags=["Claim Corrections"],
)


def authorized_claim_query(
    db: Session,
    claim_id: int,
    current_user,
):
    query = db.query(Claim).filter(
        Claim.id == claim_id
    )

    if not is_admin(current_user):
        query = query.filter(
            Claim.case_id.in_(
                db.query(Case.id)
                .filter(Case.owner_id == current_user.id)
                .statement
            )
        )

    return query


@router.patch(
    "/{claim_id}/correction",
    response_model=ClaimCorrectionResponse,
)
def correct_claim(
    claim_id: int,
    correction: ClaimCorrectionCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    try:
        initial = authorized_claim_query(
            db,
            claim_id,
            current_user,
        ).first()

        if initial is None:
            raise HTTPException(
                status_code=404,
                detail="Claim not found",
            )

        case_id = initial.case_id

        # Lock the parent case first. All future claim
        # writers must follow this same lock order.
        case_query = db.query(Case).filter(
            Case.id == case_id
        )

        if not is_admin(current_user):
            case_query = case_query.filter(
                Case.owner_id == current_user.id
            )

        case = (
            case_query
            .populate_existing()
            .with_for_update()
            .first()
        )

        if case is None:
            raise HTTPException(
                status_code=404,
                detail="Claim not found",
            )

        claim = (
            authorized_claim_query(
                db,
                claim_id,
                current_user,
            )
            .populate_existing()
            .with_for_update()
            .first()
        )

        if claim is None:
            raise HTTPException(
                status_code=404,
                detail="Claim not found",
            )

        if claim.revision != correction.expected_revision:
            raise HTTPException(
                status_code=409,
                detail="Claim revision changed. Reload before editing.",
            )

        value = correction.corrected_value.strip()

        if not value or "\x00" in value:
            raise HTTPException(
                status_code=400,
                detail="Claim text must be valid and non-empty",
            )

        if value == claim.claim_text:
            raise HTTPException(
                status_code=400,
                detail="Corrected value is unchanged",
            )

        duplicate = (
            db.query(Claim.id)
            .filter(
                Claim.case_id == claim.case_id,
                Claim.id != claim.id,
                Claim.claim_text == value,
            )
            .first()
        )

        if duplicate is not None:
            raise HTTPException(
                status_code=409,
                detail="Another claim already has this text",
            )

        record = ClaimCorrection(
            claim_id=claim.id,
            corrected_by=current_user.id,
            field_name="claim_text",
            original_value=claim.claim_text,
            corrected_value=value,
            original_revision=claim.revision,
            corrected_revision=claim.revision + 1,
            previous_status=claim.status,
            previous_confidence=claim.confidence,
            previous_reason=claim.reason,
        )

        claim.claim_text = value
        claim.revision += 1

        # Verification results belong to the old revision.
        claim.status = None
        claim.confidence = None
        claim.reason = None

        # Historical evidence and reviews remain untouched.
        db.add(record)

        queue = db.get(ClaimGraphSync, claim.id)

        if queue is None:
            queue = ClaimGraphSync(claim_id=claim.id)
            db.add(queue)

        queue.attempts = 0
        queue.last_error = None
        queue.updated_at = datetime.now(
            timezone.utc
        ).replace(tzinfo=None)

        db.flush()
        db.refresh(record)

        response = ClaimCorrectionResponse.model_validate(
            record
        )

        db.commit()

        return response

    except HTTPException:
        db.rollback()
        raise

    except SQLAlchemyError:
        db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Unable to save claim correction",
        )


@router.get(
    "/{claim_id}/corrections",
    response_model=list[ClaimCorrectionResponse],
)
def list_claim_corrections(
    claim_id: int,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    claim = authorized_claim_query(
        db,
        claim_id,
        current_user,
    ).first()

    if claim is None:
        raise HTTPException(
            status_code=404,
            detail="Claim not found",
        )

    return (
        db.query(ClaimCorrection)
        .filter(
            ClaimCorrection.claim_id == claim.id
        )
        .order_by(
            ClaimCorrection.corrected_revision.desc()
        )
        .all()
    )
