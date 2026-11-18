from datetime import datetime

from pydantic import BaseModel


class EntityCorrectionCreate(BaseModel):
    field_name: str
    corrected_value: str | None = None


class EntityCorrectionResponse(BaseModel):
    id: int
    entity_id: int
    corrected_by: int | None
    field_name: str
    original_value: str | None
    corrected_value: str | None
    corrected_at: datetime
