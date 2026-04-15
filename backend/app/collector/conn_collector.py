import json
from datetime import datetime, timezone

import redis.asyncio as aioredis

from app.config import get_settings
from app.pgclient.pool import query_on_instance

settings = get_settings()

_CONN_SQL = """
SELECT
    usename AS schema_name,
    count(*) AS count
FROM pg_stat_activity
WHERE state IS NOT NULL
GROUP BY usename
"""

_MAX_CONN_SQL = "SHOW max_connections"


async def collect_connections(instance) -> dict:
    r = aioredis.from_url(settings.redis_url, decode_responses=True)
    try:
        rows = await query_on_instance(
            instance.id, instance.host, instance.port,
            "postgres", instance.vault_path, _CONN_SQL,
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
        max_rows = await query_on_instance(
            instance.id, instance.host, instance.port,
            "postgres", instance.vault_path, _MAX_CONN_SQL,
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
        max_conn = int(max_rows[0]["max_connections"]) if max_rows else 100
        used = sum(int(r["count"]) for r in rows)
        by_schema = [{"schema_name": r["schema_name"], "count": int(r["count"])} for r in rows]

        data = {
            "instance_id": instance.id,
            "instance_name": instance.name,
            "env": instance.env,
            "max": max_conn,
            "used": used,
            "by_schema": by_schema,
            "collected_at": datetime.now(timezone.utc).isoformat(),
        }
        await r.setex(f"monitor:conn:{instance.id}", 60, json.dumps(data))
        return data
    finally:
        await r.aclose()
