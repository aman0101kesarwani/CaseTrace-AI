from datetime import datetime

from pydantic import BaseModel
from pydantic import Field


class HumanClaimReviewCreate(BaseModel):
    review_status: str
    reviewer_note: str | None = None

    expected_revision: int = Field(ge=1, strict=True)


class HumanClaimReviewResponse(BaseModel):
    id: int
    claim_id: int
    review_status: str
    reviewer_note: str | None
    reviewed_at: datetime
    claim_revision: int
