from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.authorization import require_claim_access
from app.database.connection import get_db
from app.models.claim import Claim
from app.models.human_claim_review import HumanClaimReview
from app.schemas.human_claim_review import (
    HumanClaimReviewCreate,
    HumanClaimReviewResponse,
)
from app.services.claim_revision import lock_case


router = APIRouter(
    prefix="/api/claims",
    tags=["Human Claim Reviews"],
)


@router.post(
    "/{claim_id}/review",
    response_model=HumanClaimReviewResponse,
)
def create_claim_review(
    claim_id: int,
    review: HumanClaimReviewCreate,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):

    try:

        initial = require_claim_access(
            claim_id,
            db,
            current_user,
        )

        lock_case(db, initial.case_id)

        claim = (
            db.query(Claim)
            .filter(Claim.id == claim_id)
            .populate_existing()
            .with_for_update()
            .first()
        )

        if claim is None:
            raise HTTPException(
                status_code=404,
                detail="Claim not found",
            )

        require_claim_access(
            claim_id,
            db,
            current_user,
        )

        if claim.revision != review.expected_revision:
            raise HTTPException(
                status_code=409,
                detail="Claim revision changed. Reload before reviewing.",
            )

        human_review = HumanClaimReview(
            claim_id=claim.id,
            claim_revision=claim.revision,
            review_status=review.review_status,
            reviewer_note=review.reviewer_note,
        )

        db.add(human_review)
        db.flush()
        db.refresh(human_review)

        response = HumanClaimReviewResponse.model_validate(
            human_review,
            from_attributes=True,
        )

        db.commit()

        return response

    except Exception:

        db.rollback()
        raise
