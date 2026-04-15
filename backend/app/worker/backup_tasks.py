import asyncio
import os
import subprocess
from datetime import datetime, timezone

from app.worker.celery_app import celery_app


@celery_app.task(name="app.worker.backup_tasks.run_schema_backup")
def run_schema_backup(backup_record_id: int) -> dict:
    async def _run():
        from sqlalchemy import select

        from app.database import AsyncSessionLocal
        from app.models.ops_backup_record import BackupRecord
        from app.models.ops_instance import OpsInstance

        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(BackupRecord).where(BackupRecord.id == backup_record_id)
            )
            record = result.scalar_one_or_none()
            if not record:
                return {"error": "Backup record not found"}

            inst_result = await db.execute(
                select(OpsInstance).where(OpsInstance.id == record.instance_id)
            )
            instance = inst_result.scalar_one_or_none()

        if not instance:
            return {"error": "Instance not found"}

        key = instance.vault_path.upper().replace("-", "_")
        user = os.environ.get(f"PG_CRED_{key}_USER", "postgres")
        password = os.environ.get(f"PG_CRED_{key}_PASS", "")
        output_path = f"/tmp/backup_{backup_record_id}_{record.schema_name}.dump"

        env = os.environ.copy()
        env["PGPASSWORD"] = password

        cmd = [
            "pg_dump",
            "-h", instance.host,
            "-p", str(instance.port),
            "-U", user,
            "-d", record.db_name,
            "-n", record.schema_name,
            "-Fc",
            "-f", output_path,
        ]

        try:
            proc = subprocess.run(cmd, env=env, capture_output=True, timeout=3600)
            if proc.returncode != 0:
                raise RuntimeError(proc.stderr.decode())
            size = os.path.getsize(output_path)
            status = "success"
            error_msg = None
        except Exception as e:
            size = None
            status = "failed"
            error_msg = str(e)
            output_path = None

        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(BackupRecord).where(BackupRecord.id == backup_record_id)
            )
            record = result.scalar_one()
            record.status = status
            record.size_bytes = size
            record.storage_path = output_path
            record.error_msg = error_msg
            record.pitr_point = datetime.now(timezone.utc)
            await db.commit()

        return {"status": status, "size_bytes": size}

    return asyncio.run(_run())


@celery_app.task(name="app.worker.backup_tasks.run_all_backups")
def run_all_backups() -> None:
    async def _run():
        from sqlalchemy import select

        from app.database import AsyncSessionLocal
        from app.models.ops_schema import OpsSchema
        from app.services.backup_svc import trigger_schema_backup

        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(OpsSchema).where(OpsSchema.status == "active")
            )
            schemas = result.scalars().all()
            for schema in schemas:
                await trigger_schema_backup(db, schema.id, "scheduler")

    asyncio.run(_run())
