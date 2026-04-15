from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.services import monitor_svc

router = APIRouter(tags=["monitor"])


@router.get("/monitor/connections")
async def get_connections(
    instance_id: int | None = Query(None),
    _: str = Depends(get_current_user),
):
    ids = [instance_id] if instance_id else None
    return await monitor_svc.get_connections(ids)


@router.get("/monitor/slow-queries")
async def get_slow_queries(
    instance_id: int | None = Query(None),
    sort_by: str = Query("avg_ms"),
    _: str = Depends(get_current_user),
):
    return await monitor_svc.get_slow_queries(instance_id, sort_by)


@router.get("/monitor/slow-queries/{instance_id}/explain")
async def explain_slow_query(
    instance_id: int,
    sql: str = Query(...),
    _: str = Depends(get_current_user),
):
    from app.database import AsyncSessionLocal
    from app.models.ops_instance import OpsInstance
    from app.pgclient import pool as pgpool

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(OpsInstance).where(OpsInstance.id == instance_id))
        instance = result.scalar_one_or_none()
    if not instance:
        return {"error": "Instance not found"}
    try:
        rows = await pgpool.query_on_instance(
            instance.id,
            instance.host,
            instance.port,
            "postgres",
            instance.vault_path,
            f"EXPLAIN (FORMAT JSON) {sql}",
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
        return {"plan": rows}
    except Exception as e:
        return {"error": str(e)}
