import csv
import io

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ops_audit_log import AuditLog


async def list_audit_logs(
    db: AsyncSession,
    op_type: str | None = None,
    schema_id: int | None = None,
    operator: str | None = None,
    search: str | None = None,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    stmt = select(AuditLog)
    if op_type:
        stmt = stmt.where(AuditLog.op_type == op_type)
    if schema_id:
        stmt = stmt.where(AuditLog.schema_id == schema_id)
    if operator:
        stmt = stmt.where(AuditLog.operator == operator)
    if search:
        stmt = stmt.where(
            or_(
                AuditLog.sql_text.ilike(f"%{search}%"),
                AuditLog.operator.ilike(f"%{search}%"),
            )
        )

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total_result = await db.execute(count_stmt)
    total = total_result.scalar() or 0

    stmt = stmt.order_by(AuditLog.executed_at.desc())
    stmt = stmt.offset((page - 1) * page_size).limit(page_size)
    result = await db.execute(stmt)
    logs = result.scalars().all()

    return {
        "items": [
            {
                "id": log.id,
                "time": log.executed_at,
                "op_type": log.op_type,
                "operator": log.operator,
                "target": f"schema:{log.schema_id}" if log.schema_id else None,
                "sql_text": log.sql_text,
                "status": log.status,
                "client_ip": str(log.client_ip) if log.client_ip else None,
                "app_name": log.app_name,
                "session_pid": log.session_pid,
                "diff_before": log.diff_before,
                "diff_after": log.diff_after,
            }
            for log in logs
        ],
        "total": total,
    }


async def export_audit_csv(db: AsyncSession, start_time=None, end_time=None) -> str:
    stmt = select(AuditLog).order_by(AuditLog.executed_at.desc())
    if start_time:
        stmt = stmt.where(AuditLog.executed_at >= start_time)
    if end_time:
        stmt = stmt.where(AuditLog.executed_at <= end_time)

    result = await db.execute(stmt)
    logs = result.scalars().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "executed_at", "op_type", "operator", "schema_id", "status", "sql_text"])
    for log in logs:
        writer.writerow(
            [log.id, log.executed_at, log.op_type, log.operator, log.schema_id, log.status, log.sql_text]
        )
    return buf.getvalue()
