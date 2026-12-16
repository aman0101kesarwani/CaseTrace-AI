from datetime import datetime
from typing import Literal

from pydantic import BaseModel


CorrectionResourceType = Literal[
    "entity",
    "event",
    "date",
    "document",
    "relationship",
    "claim",
]

CorrectionOrder = Literal["asc", "desc"]


class CorrectionHistoryItem(BaseModel):
    correction_id: int
    case_id: int
    resource_type: CorrectionResourceType
    resource_id: int
    resource_label: str
    field_name: str

    original_value: str | None
    corrected_value: str | None

    corrected_by: int | None
    actor_name: str | None
    corrected_at: datetime

    is_unchanged: bool

    document_id: int | None
    page_id: int | None
    page_number: int | None

    original_revision: int | None
    corrected_revision: int | None

    previous_status: str | None
    previous_confidence: float | None
    previous_reason: str | None


class CorrectionHistoryResponse(BaseModel):
    case_id: int
    page: int
    page_size: int
    total: int
    total_pages: int
    order: CorrectionOrder
    resource_type: CorrectionResourceType | None
    field_name: str | None
    items: list[CorrectionHistoryItem]