from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth_dependencies import get_current_user
from app.database.connection import get_db
from app.models.claim import Claim
from app.models.human_claim_review import HumanClaimReview
from app.schemas.human_claim_review import (
    HumanClaimReviewCreate,
    HumanClaimReviewResponse,
)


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
    claim = db.query(Claim).filter(Claim.id == claim_id).first()

    if claim is None:
        raise HTTPException(
            status_code=404,
            detail="Claim not found",
        )

    human_review = HumanClaimReview(
        claim_id=claim_id,
        review_status=review.review_status,
        reviewer_note=review.reviewer_note,
    )

    db.add(human_review)
    db.commit()
    db.refresh(human_review)

    return human_review