from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ClaimCorrectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_name: Literal["claim_text"]

    corrected_value: str = Field(
        min_length=1,
        max_length=10000,
        strict=True,
    )

    expected_revision: int = Field(
        ge=1,
        le=2147483646,
        strict=True,
    )


class ClaimCorrectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    claim_id: int
    corrected_by: int | None
    field_name: str

    original_value: str
    corrected_value: str

    original_revision: int
    corrected_revision: int

    previous_status: str | None
    previous_confidence: float | None
    previous_reason: str | None

    corrected_at: datetime
