import asyncio

from app.worker.celery_app import celery_app


@celery_app.task(name="app.worker.collector_tasks.collect_all_connections")
def collect_all_connections() -> None:
    async def _run():
        from sqlalchemy import select

        from app.collector.conn_collector import collect_connections
        from app.database import AsyncSessionLocal
        from app.models.ops_instance import OpsInstance

        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(OpsInstance).where(OpsInstance.status == "active")
            )
            instances = result.scalars().all()
        for instance in instances:
            try:
                await collect_connections(instance)
            except Exception as e:
                print(f"[collect_connections] instance {instance.id} error: {e}")

    asyncio.run(_run())


@celery_app.task(name="app.worker.collector_tasks.collect_all_slow_queries")
def collect_all_slow_queries() -> None:
    async def _run():
        from sqlalchemy import select

        from app.collector.slow_query_collector import collect_slow_queries
        from app.database import AsyncSessionLocal
        from app.models.ops_instance import OpsInstance

        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(OpsInstance).where(OpsInstance.status == "active")
            )
            instances = result.scalars().all()
        for instance in instances:
            try:
                await collect_slow_queries(instance)
            except Exception as e:
                print(f"[collect_slow_queries] instance {instance.id} error: {e}")

    asyncio.run(_run())


@celery_app.task(name="app.worker.collector_tasks.collect_all_schema_permissions")
def collect_all_schema_permissions() -> None:
    async def _run():
        from sqlalchemy import select

        from app.collector.schema_collector import collect_schema_permissions
        from app.database import AsyncSessionLocal
        from app.models.ops_instance import OpsInstance
        from app.models.ops_schema import OpsSchema

        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(OpsSchema, OpsInstance)
                .join(OpsInstance, OpsSchema.instance_id == OpsInstance.id)
                .where(OpsInstance.status == "active")
                .where(OpsSchema.status == "active")
            )
            rows = result.all()

        for schema, instance in rows:
            try:
                async with AsyncSessionLocal() as db:
                    await collect_schema_permissions(
                        instance, schema.db_name, schema.schema_name, db, schema.id
                    )
                print(f"[schema_permissions] collected {instance.name}/{schema.schema_name}")
            except Exception as e:
                print(f"[schema_permissions] {instance.name}/{schema.schema_name} error: {e}")

    asyncio.run(_run())
