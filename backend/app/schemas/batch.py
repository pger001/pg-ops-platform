from pydantic import BaseModel
from app.analyzer.sql_analyzer import RiskLevel


class BatchSubmitRequest(BaseModel):
    sql_text: str
    schema_ids: list[int]


class RiskItemResponse(BaseModel):
    level: RiskLevel
    message: str
    suggestion: str = ""


class BatchJobResponse(BaseModel):
    job_id: int | None = None
    status: str
    risks: list[RiskItemResponse]
    message: str = ""
    results: list["TargetResult"] | None = None  # present when executed synchronously


class TargetResult(BaseModel):
    schema_id: int
    status: str
    error_msg: str | None = None
    duration_ms: int | None = None


class BatchResultResponse(BaseModel):
    job_id: int
    results: list[TargetResult]
    success_count: int
    error_count: int
