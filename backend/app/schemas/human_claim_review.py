from datetime import datetime

from pydantic import BaseModel


class HumanClaimReviewCreate(BaseModel):
    review_status: str
    reviewer_note: str | None = None


class HumanClaimReviewResponse(BaseModel):
    id: int
    claim_id: int
    review_status: str
    reviewer_note: str | None
    reviewed_at: datetime