import asyncio

from app.worker.celery_app import celery_app


@celery_app.task(name="app.worker.batch_tasks.execute_batch_job")
def execute_batch_job(job_id: int) -> dict:
    async def _run():
        from app.database import AsyncSessionLocal
        from app.services.batch_svc import run_batch_job

        async with AsyncSessionLocal() as db:
            results = await run_batch_job(db, job_id)
        return [r.model_dump() for r in results]

    return asyncio.run(_run())
