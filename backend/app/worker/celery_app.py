from celery import Celery

from app.config import get_settings

settings = get_settings()

celery_app = Celery(
    "pg_ops_platform",
    broker=settings.redis_url,
    backend=settings.redis_url,
    include=[
        "app.worker.batch_tasks",
        "app.worker.collector_tasks",
        "app.worker.backup_tasks",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    enable_utc=True,
    beat_schedule={
        "collect_connections": {
            "task": "app.worker.collector_tasks.collect_all_connections",
            "schedule": 30.0,
        },
        "collect_slow_queries": {
            "task": "app.worker.collector_tasks.collect_all_slow_queries",
            "schedule": 300.0,
        },
        "collect_schema_permissions": {
            "task": "app.worker.collector_tasks.collect_all_schema_permissions",
            "schedule": 3600.0,  # Every hour
        },
        "nightly_backup": {
            "task": "app.worker.backup_tasks.run_all_backups",
            "schedule": 86400.0,  # Every day (beat cron: hour=2 in production)
        },
    },
)
