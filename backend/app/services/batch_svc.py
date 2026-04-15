import asyncio
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.analyzer.sql_analyzer import RiskLevel, analyze, is_blocked
from app.models.ops_audit_log import AuditLog
from app.models.ops_batch_job import BatchJob, BatchJobResult
from app.models.ops_instance import OpsInstance
from app.models.ops_schema import OpsSchema
from app.pgclient import pool as pgpool
from app.schemas.batch import BatchJobResponse, BatchResultResponse, BatchSubmitRequest, RiskItemResponse, TargetResult


async def submit_batch_job(
    db: AsyncSession,
    req: BatchSubmitRequest,
    operator: str,
    client_ip: str | None = None,
    app_name: str | None = None,
) -> BatchJobResponse:
    risks = analyze(req.sql_text)
    risk_responses = [RiskItemResponse(level=r.level, message=r.message, suggestion=r.suggestion) for r in risks]
    max_risk = RiskLevel.BLOCK if is_blocked(risks) else (RiskLevel.WARN if risks else RiskLevel.OK)

    if is_blocked(risks):
        # Write one rejected audit log (without schema_id FK to avoid constraint issues)
        log = AuditLog(
            schema_id=None,
            op_type="DDL",
            operator=operator,
            client_ip=client_ip,
            app_name=app_name,
            sql_text=req.sql_text,
            status="rejected",
            risk_level="block",
        )
        db.add(log)
        await db.commit()
        return BatchJobResponse(
            status="rejected",
            risks=risk_responses,
            message="SQL contains BLOCK-level risks and was rejected",
        )

    job_status = "pending_approval" if risks else "queued"
    job = BatchJob(
        sql_text=req.sql_text,
        risk_level=max_risk.value,
        targets={"schema_ids": req.schema_ids},
        status=job_status,
        created_by=operator,
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)

    if job_status == "queued":
        from app.config import get_settings
        celery_dispatched = False
        if get_settings().celery_enabled:
            try:
                from app.worker.batch_tasks import execute_batch_job
                execute_batch_job.delay(job.id)
                celery_dispatched = True
            except Exception:
                pass

        if not celery_dispatched:
            # Celery unavailable — run synchronously and mark job as running
            job.status = "running"
            await db.commit()
            target_results = await run_batch_job(db, job.id)
            all_ok = all(r.status == "success" for r in target_results)
            return BatchJobResponse(
                job_id=job.id,
                status="completed" if all_ok else "partial_failure",
                risks=risk_responses,
                message="Executed synchronously (Celery not available)",
                results=target_results,
            )

    return BatchJobResponse(
        job_id=job.id,
        status=job_status,
        risks=risk_responses,
        message="Job queued" if job_status == "queued" else "Job pending approval",
    )


async def run_batch_job(db: AsyncSession, job_id: int) -> list[TargetResult]:
    result = await db.execute(select(BatchJob).where(BatchJob.id == job_id))
    job = result.scalar_one_or_none()
    if not job:
        return []

    schema_ids = job.targets.get("schema_ids", []) if job.targets else []
    schemas_result = await db.execute(
        select(OpsSchema, OpsInstance)
        .join(OpsInstance, OpsSchema.instance_id == OpsInstance.id)
        .where(OpsSchema.id.in_(schema_ids))
    )
    schemas = schemas_result.all()

    # Auto-capture rollback snapshot before executing destructive SQL
    sql_upper = job.sql_text.upper()
    is_destructive = any(k in sql_upper for k in ('DROP TABLE', 'DROP VIEW', 'DROP COLUMN', 'DELETE'))
    if is_destructive and schemas:
        from app.models.ops_backup_record import BackupRecord
        from app.services.rollback_capture import capture_rollback_for_sql
        # Use the first schema as representative (all schemas share the SQL)
        first_schema, first_instance = schemas[0]
        try:
            captures = await capture_rollback_for_sql(
                job.sql_text,
                first_instance.id, first_instance.host, first_instance.port,
                first_schema.db_name, first_instance.vault_path,
                first_schema.schema_name,
                pg_user=first_instance.pg_user or "",
                pg_password=first_instance.pg_password or "",
            )
            for target_obj, rollback_sql in captures:
                snap = BackupRecord(
                    instance_id=first_instance.id,
                    db_name=first_schema.db_name,
                    schema_name=first_schema.schema_name,
                    backup_type="rollback_snapshot",
                    status="success",
                    target_object=target_obj,
                    rollback_sql=rollback_sql,
                    triggered_by_job_id=job_id,
                    retain_days=30,
                )
                db.add(snap)
            await db.commit()
        except Exception:
            pass  # snapshot failure must not block execution

    async def execute_one(schema: OpsSchema, instance: OpsInstance) -> TargetResult:
        res = await pgpool.execute_on_instance(
            instance.id, instance.host, instance.port,
            schema.db_name, instance.vault_path, job.sql_text,
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
        result_obj = BatchJobResult(
            job_id=job_id,
            schema_id=schema.id,
            status=res["status"],
            error_msg=res.get("error"),
            duration_ms=res["duration_ms"],
        )
        log = AuditLog(
            instance_id=instance.id,
            schema_id=schema.id,
            op_type="DDL",
            operator=job.created_by,
            sql_text=job.sql_text,
            status=res["status"],
            risk_level=job.risk_level,
        )
        return result_obj, log

    tasks = [execute_one(s, i) for s, i in schemas]
    results_and_logs = await asyncio.gather(*tasks, return_exceptions=True)

    target_results = []
    for item in results_and_logs:
        if isinstance(item, Exception):
            target_results.append(TargetResult(schema_id=0, status="error", error_msg=str(item)))
            continue
        result_obj, log = item
        db.add(result_obj)
        db.add(log)
        target_results.append(TargetResult(
            schema_id=result_obj.schema_id,
            status=result_obj.status,
            error_msg=result_obj.error_msg,
            duration_ms=result_obj.duration_ms,
        ))

    all_success = all(r.status == "success" for r in target_results)
    job.status = "completed" if all_success else "partial_failure"
    await db.commit()
    return target_results


async def approve_batch_job(
    db: AsyncSession, job_id: int, approver: str
) -> BatchJobResponse:
    result = await db.execute(select(BatchJob).where(BatchJob.id == job_id))
    job = result.scalar_one_or_none()
    if not job:
        return BatchJobResponse(status="not_found", risks=[], message="Job not found")

    job.status = "queued"
    job.approved_by = approver
    await db.commit()

    try:
        from app.worker.batch_tasks import execute_batch_job
        execute_batch_job.delay(job.id)
    except Exception:
        pass

    return BatchJobResponse(
        job_id=job.id,
        status="queued",
        risks=[],
        message="Job approved and queued",
    )


async def get_job_results(db: AsyncSession, job_id: int) -> BatchResultResponse:
    result = await db.execute(
        select(BatchJobResult).where(BatchJobResult.job_id == job_id)
    )
    rows = result.scalars().all()
    targets = [
        TargetResult(
            schema_id=r.schema_id,
            status=r.status,
            error_msg=r.error_msg,
            duration_ms=r.duration_ms,
        )
        for r in rows
    ]
    success_count = sum(1 for t in targets if t.status == "success")
    return BatchResultResponse(
        job_id=job_id,
        results=targets,
        success_count=success_count,
        error_count=len(targets) - success_count,
    )
