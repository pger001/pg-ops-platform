from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.models.ops_backup_record import BackupRecord
from app.models.ops_instance import OpsInstance
from app.models.ops_schema import OpsSchema
from app.pgclient.pool import execute_on_instance
from app.services import backup_svc

router = APIRouter(tags=["backup"])


@router.get("/backup")
async def list_backups(
    instance_id: int | None = Query(None),
    status: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    return await backup_svc.list_backup_records(db, instance_id, status)


@router.get("/backup/summary")
async def backup_summary(
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    records = await backup_svc.list_backup_records(db)
    total = len(records)
    success = sum(1 for r in records if r["status"] == "success")
    failed = sum(1 for r in records if r["status"] == "failed")
    return {"total": total, "success": success, "failed": failed}


@router.post("/backup/schema/{schema_id}")
async def trigger_backup(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    user: str = Depends(get_current_user),
):
    return await backup_svc.trigger_schema_backup(db, schema_id, user)


@router.get("/backup/{backup_id}")
async def get_backup(
    backup_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    records = await backup_svc.list_backup_records(db)
    for r in records:
        if r["id"] == backup_id:
            return r
    raise HTTPException(status_code=404, detail="Backup record not found")


@router.post("/backup/{backup_id}/rollback")
async def execute_rollback(
    backup_id: int,
    db: AsyncSession = Depends(get_db),
    user: str = Depends(get_current_user),
):
    """Execute the stored rollback SQL against the original schema."""
    row = await db.execute(select(BackupRecord).where(BackupRecord.id == backup_id))
    record = row.scalar_one_or_none()
    if not record:
        raise HTTPException(status_code=404, detail="Backup record not found")
    if not record.rollback_sql:
        raise HTTPException(status_code=400, detail="This backup has no rollback SQL")

    # Find a schema to run against
    schema_row = await db.execute(
        select(OpsSchema, OpsInstance)
        .join(OpsInstance, OpsSchema.instance_id == OpsInstance.id)
        .where(
            OpsSchema.instance_id == record.instance_id,
            OpsSchema.db_name == record.db_name,
        )
        .limit(1)
    )
    pair = schema_row.first()
    if not pair:
        raise HTTPException(status_code=404, detail="No matching schema/instance found")

    schema, instance = pair

    # Strip comment lines, execute each statement
    stmts = [
        line.strip() for line in record.rollback_sql.splitlines()
        if line.strip() and not line.strip().startswith('--')
    ]
    errors = []
    for stmt in stmts:
        if not stmt.endswith(';'):
            stmt += ';'
        result = await execute_on_instance(
            instance.id, instance.host, instance.port,
            schema.db_name, instance.vault_path, stmt,
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
        if result["status"] == "error":
            errors.append(result["error"])

    if errors:
        return {"status": "partial_failure", "errors": errors}
    return {"status": "success", "message": f"Rollback executed by {user}"}
