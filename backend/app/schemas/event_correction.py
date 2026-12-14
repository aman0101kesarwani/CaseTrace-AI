from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class EventCorrectionCreate(BaseModel):
    field_name: str
    corrected_value: str | None


class EventCorrectionBatchCreate(BaseModel):
    corrections: list[EventCorrectionCreate] = Field(
        min_length=1,
        max_length=3,
    )


class EventCorrectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_id: int
    corrected_by: int | None
    field_name: str
    original_value: str | None
    corrected_value: str | None
    corrected_at: datetime