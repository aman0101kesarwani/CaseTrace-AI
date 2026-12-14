from datetime import datetime

from pydantic import BaseModel, ConfigDict


class DateCorrectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_name: str
    corrected_value: str


class DateCorrectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    extracted_date_id: int
    corrected_by: int | None
    field_name: str
    original_value: str
    corrected_value: str
    corrected_at: datetime