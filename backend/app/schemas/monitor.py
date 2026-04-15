from datetime import datetime
from pydantic import BaseModel


class SchemaConnInfo(BaseModel):
    schema_name: str
    count: int


class InstanceConnResponse(BaseModel):
    instance_id: int
    instance_name: str
    env: str
    max: int
    used: int
    by_schema: list[SchemaConnInfo]
    collected_at: datetime


class SlowQueryItem(BaseModel):
    rank: int
    sql: str
    calls: int
    avg_ms: float
    total_ms: float
    cache_hit_ratio: float | None = None
    schema_hint: str | None = None
    suggestion: str = ""
