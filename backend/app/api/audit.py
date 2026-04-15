from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.models.ops_audit_log import AuditLog
from app.services import audit_svc

router = APIRouter(tags=["audit"])


@router.get("/audit")
async def list_audit_logs(
    op_type: str | None = Query(None),
    schema_id: int | None = Query(None),
    operator: str | None = Query(None),
    search: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    return await audit_svc.list_audit_logs(db, op_type, schema_id, operator, search, page, page_size)


@router.get("/audit/export")
async def export_audit(
    start_time: datetime | None = Query(None),
    end_time: datetime | None = Query(None),
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    csv_data = await audit_svc.export_audit_csv(db, start_time, end_time)
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=audit_logs.csv"},
    )


@router.get("/audit/{log_id}")
async def get_audit_log(
    log_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    result = await db.execute(select(AuditLog).where(AuditLog.id == log_id))
    log = result.scalar_one_or_none()
    if not log:
        raise HTTPException(status_code=404, detail="Audit log not found")
    return {
        "id": log.id,
        "time": log.executed_at,
        "op_type": log.op_type,
        "operator": log.operator,
        "schema_id": log.schema_id,
        "sql_text": log.sql_text,
        "status": log.status,
        "client_ip": str(log.client_ip) if log.client_ip else None,
        "app_name": log.app_name,
        "session_pid": log.session_pid,
        "diff_before": log.diff_before,
        "diff_after": log.diff_after,
    }
