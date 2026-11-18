from pydantic import BaseModel


class CaseSummaryStatistics(BaseModel):
    documents: int
    pages: int
    entities: int
    events: int
    claims: int
    contradictions: int


class CaseSummaryResponse(BaseModel):
    case_id: int
    title: str
    description: str | None
    case_type: str | None
    jurisdiction: str | None
    case_number: str | None
    status: str
    statistics: CaseSummaryStatistics