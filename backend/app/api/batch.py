import asyncio
import time

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request

from app.api.deps import get_current_user, get_db
from app.analyzer.sql_analyzer import analyze, is_blocked
from app.models.ops_batch_job import BatchJob
from app.models.ops_instance import OpsInstance
from app.models.ops_schema import OpsSchema
from app.pgclient.pool import query_on_instance
from app.schemas.batch import BatchJobResponse, BatchResultResponse, BatchSubmitRequest, RiskItemResponse
from app.services import batch_svc

router = APIRouter(tags=["batch"])


# ─── Parallel Query ───────────────────────────────────────────────────────────

class ParallelQueryRequest(BaseModel):
    schema_id: int
    tables: list[str]          # 表名列表（最多 20 个）
    where_clause: str = ""     # 可选 WHERE 条件，不含 WHERE 关键字
    limit: int = 100           # 每表返回行数上限


async def _query_one_table(
    instance: OpsInstance,
    schema: OpsSchema,
    table: str,
    where_clause: str,
    limit: int,
) -> dict:
    """查询单张表，返回结构化结果。"""
    table_clean = table.strip().strip('"')
    full_name = f'"{schema.schema_name}"."{table_clean}"'
    where_part = f" WHERE {where_clause}" if where_clause.strip() else ""
    sql = f"SELECT * FROM {full_name}{where_part} LIMIT {limit}"

    start = time.monotonic()
    try:
        rows = await query_on_instance(
            instance.id, instance.host, instance.port,
            schema.db_name, instance.vault_path, sql,
            pg_user=instance.pg_user or "",
            pg_password=instance.pg_password or "",
        )
        duration_ms = int((time.monotonic() - start) * 1000)
        columns = list(rows[0].keys()) if rows else []
        return {
            "table": table_clean,
            "columns": columns,
            "rows": [[str(v) if v is not None else None for v in row.values()] for row in rows],
            "total": len(rows),
            "duration_ms": duration_ms,
            "error": None,
        }
    except Exception as e:
        duration_ms = int((time.monotonic() - start) * 1000)
        return {
            "table": table_clean,
            "columns": [],
            "rows": [],
            "total": 0,
            "duration_ms": duration_ms,
            "error": str(e),
        }


@router.post("/batch/query")
async def parallel_query(
    body: ParallelQueryRequest,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    """并行查询多张表，每张表独立返回结果。最多支持 20 张表。"""
    tables = body.tables[:20]   # 安全限制

    schema_row = await db.execute(select(OpsSchema).where(OpsSchema.id == body.schema_id))
    schema = schema_row.scalar_one_or_none()
    if not schema:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Schema not found")

    inst_row = await db.execute(select(OpsInstance).where(OpsInstance.id == schema.instance_id))
    instance = inst_row.scalar_one_or_none()
    if not instance:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Instance not found")

    # 并发执行所有表查询
    tasks = [
        _query_one_table(instance, schema, t, body.where_clause, body.limit)
        for t in tables
    ]
    results = await asyncio.gather(*tasks)
    total_ms = sum(r["duration_ms"] for r in results)

    return {
        "schema": f"{schema.db_name}.{schema.schema_name}",
        "instance": instance.name,
        "results": list(results),
        "total_ms": total_ms,
    }


@router.post("/batch/analyze")
async def analyze_sql(body: BatchSubmitRequest):
    risks = analyze(body.sql_text)
    return {
        "risks": [RiskItemResponse(level=r.level, message=r.message, suggestion=r.suggestion) for r in risks],
        "blocked": is_blocked(risks),
    }


@router.post("/batch/submit", response_model=BatchJobResponse)
async def submit_batch(
    body: BatchSubmitRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: str = Depends(get_current_user),
):
    client_ip = request.client.host if request.client else None
    app_name = request.headers.get("X-App-Name")
    return await batch_svc.submit_batch_job(db, body, user, client_ip, app_name)


@router.post("/batch/{job_id}/approve", response_model=BatchJobResponse)
async def approve_job(
    job_id: int,
    db: AsyncSession = Depends(get_db),
    user: str = Depends(get_current_user),
):
    return await batch_svc.approve_batch_job(db, job_id, user)


@router.get("/batch/{job_id}/results", response_model=BatchResultResponse)
async def get_job_results(
    job_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    return await batch_svc.get_job_results(db, job_id)


@router.get("/batch")
async def list_jobs(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    offset = (page - 1) * page_size
    result = await db.execute(
        select(BatchJob).order_by(BatchJob.created_at.desc()).offset(offset).limit(page_size)
    )
    jobs = result.scalars().all()
    return {
        "items": [
            {
                "id": j.id,
                "status": j.status,
                "risk_level": j.risk_level,
                "created_by": j.created_by,
                "approved_by": j.approved_by,
                "created_at": j.created_at,
            }
            for j in jobs
        ],
        "page": page,
        "page_size": page_size,
    }
