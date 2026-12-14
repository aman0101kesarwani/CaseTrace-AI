from datetime import datetime

from pydantic import BaseModel, ConfigDict


DOCUMENT_TYPES = (
    "FIR/Complaint",
    "Witness Statement",
    "Court Order",
    "Judgment",
    "Affidavit",
    "Evidence Report",
    "Medical Report",
    "Agreement",
    "Other",
)


class DocumentCorrectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_name: str
    corrected_value: str | None


class DocumentCorrectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    document_id: int
    corrected_by: int | None
    field_name: str
    original_value: str | None
    corrected_value: str | None
    corrected_at: datetime
