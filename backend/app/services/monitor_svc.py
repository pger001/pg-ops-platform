import json

import redis.asyncio as aioredis

from app.config import get_settings

settings = get_settings()


def _get_redis():
    return aioredis.from_url(settings.redis_url, decode_responses=True)


async def get_connections(instance_ids: list[int] | None = None) -> list[dict]:
    r = _get_redis()
    keys = await r.keys("monitor:conn:*")
    results = []
    for key in keys:
        iid = int(key.split(":")[-1])
        if instance_ids and iid not in instance_ids:
            continue
        data = await r.get(key)
        if data:
            results.append(json.loads(data))
    await r.aclose()
    return results


async def get_slow_queries(instance_id: int | None = None, sort_by: str = "avg_ms") -> list[dict]:
    r = _get_redis()
    if instance_id:
        keys = [f"monitor:slow:{instance_id}"]
    else:
        keys = await r.keys("monitor:slow:*")

    results = []
    for key in keys:
        data = await r.get(key)
        if data:
            items = json.loads(data)
            results.extend(items if isinstance(items, list) else [items])

    await r.aclose()
    valid_sort = {"avg_ms", "calls", "total_ms"}
    if sort_by not in valid_sort:
        sort_by = "avg_ms"
    results.sort(key=lambda x: x.get(sort_by, 0), reverse=True)
    return results
