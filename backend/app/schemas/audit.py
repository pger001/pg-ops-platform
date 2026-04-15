from datetime import datetime
from pydantic import BaseModel


class AuditLogItem(BaseModel):
    id: int
    time: datetime
    op_type: str
    operator: str
    target: str | None = None
    sql_text: str | None = None
    status: str
    client_ip: str | None = None
    app_name: str | None = None
    session_pid: int | None = None
    diff_before: str | None = None
    diff_after: str | None = None


class AuditListResponse(BaseModel):
    items: list[AuditLogItem]
    total: int
