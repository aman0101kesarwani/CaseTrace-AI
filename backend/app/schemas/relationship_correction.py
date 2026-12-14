from datetime import datetime

from pydantic import BaseModel, ConfigDict


RELATIONSHIP_TYPES = (
    "INVOLVED_IN",
    "ASSOCIATED_WITH",
)


class RelationshipCorrectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_name: str
    corrected_value: str


class RelationshipCorrectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    relationship_id: int
    corrected_by: int | None
    field_name: str
    original_value: str | None
    corrected_value: str
    corrected_at: datetime
