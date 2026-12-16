from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
)


EntityField = Literal[
    "name",
    "entity_type",
    "description",
]

CorrectionValue = Annotated[
    str,
    StringConstraints(strict=True, max_length=10000),
]


class EntityCorrectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_name: EntityField
    corrected_value: CorrectionValue | None


class EntityCorrectionBatchCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    corrections: list[EntityCorrectionCreate] = Field(
        min_length=1,
        max_length=3,
    )


class EntityCorrectionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    entity_id: int
    corrected_by: int | None
    field_name: str
    original_value: str | None
    corrected_value: str | None
    corrected_at: datetime


class EntityCorrectionBatchResponse(BaseModel):
    entity_id: int
    corrections: list[EntityCorrectionResponse]
