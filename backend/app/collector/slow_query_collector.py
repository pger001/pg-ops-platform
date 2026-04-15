import json

import redis.asyncio as aioredis

from app.config import get_settings
from app.pgclient.pool import query_on_instance

settings = get_settings()

_SLOW_SQL = """
SELECT
    row_number() OVER (ORDER BY mean_exec_time DESC) AS rank,
    query AS sql,
    calls,
    round(mean_exec_time::numeric, 2) AS avg_ms,
    round(total_exec_time::numeric, 2) AS total_ms,
    round(
        (shared_blks_hit::numeric / NULLIF(shared_blks_hit + shared_blks_read, 0)) * 100, 2
    ) AS cache_hit_ratio
FROM pg_stat_statements
WHERE calls > 5
ORDER BY mean_exec_time DESC
LIMIT 20
"""


async def collect_slow_queries(instance) -> list[dict]:
    r = aioredis.from_url(settings.redis_url, decode_responses=True)
    try:
        rows = await query_on_instance(
            instance.id, instance.host, instance.port,
            "postgres", instance.vault_path, _SLOW_SQL,
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
        items = []
        for row in rows:
            avg_ms = float(row.get("avg_ms") or 0)
            suggestion = ""
            if avg_ms > 1000:
                suggestion = "查询耗时超过 1s，建议添加索引或优化查询计划"
            elif avg_ms > 500:
                suggestion = "查询耗时超过 500ms，可检查是否缺少索引"
            items.append({
                "rank": row.get("rank"),
                "sql": row.get("sql", ""),
                "calls": row.get("calls", 0),
                "avg_ms": avg_ms,
                "total_ms": float(row.get("total_ms") or 0),
                "cache_hit_ratio": float(row.get("cache_hit_ratio") or 0),
                "schema_hint": None,
                "suggestion": suggestion,
                "instance_id": instance.id,
                "instance_name": instance.name,
            })

        await r.setex(f"monitor:slow:{instance.id}", 360, json.dumps(items))
        return items
    except Exception as e:
        # pg_stat_statements may not be installed on all instances
        print(f"[slow_query_collector] instance {instance.id}: {e}")
        return []
    finally:
        await r.aclose()
