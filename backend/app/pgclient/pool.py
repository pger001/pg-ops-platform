import asyncio
import os
import time
from typing import Any

import asyncpg

_pools: dict[int, asyncpg.Pool] = {}
_lock = asyncio.Lock()


async def get_pool(
    instance_id: int,
    host: str,
    port: int,
    db: str,
    vault_path: str,
    *,
    pg_user: str = "",
    pg_password: str = "",
) -> asyncpg.Pool:
    async with _lock:
        if instance_id not in _pools:
            # 优先使用直接传入的凭证，否则回退到环境变量（vault_path 映射）
            user = pg_user
            password = pg_password
            if not user:
                key = vault_path.upper().replace("-", "_")
                user = os.environ.get(f"PG_CRED_{key}_USER", "")
                password = os.environ.get(f"PG_CRED_{key}_PASS", "")

            async def init_conn(conn):
                await conn.execute("SET application_name = 'pg_ops_platform'")

            pool = await asyncpg.create_pool(
                host=host,
                port=port,
                database=db,
                user=user,
                password=password,
                min_size=2,
                max_size=10,
                command_timeout=30,
                init=init_conn,
            )
            _pools[instance_id] = pool
        return _pools[instance_id]


async def reset_pool(instance_id: int) -> None:
    """关闭并移除指定实例的连接池（凭证更新后调用）。"""
    async with _lock:
        pool = _pools.pop(instance_id, None)
        if pool:
            await pool.close()


async def close_all() -> None:
    async with _lock:
        for pool in _pools.values():
            await pool.close()
        _pools.clear()


async def execute_on_instance(
    instance_id: int,
    host: str,
    port: int,
    db: str,
    vault_path: str,
    sql: str,
    timeout_ms: int = 30000,
    *,
    pg_user: str = "",
    pg_password: str = "",
) -> dict[str, Any]:
    start = time.monotonic()
    try:
        pool = await get_pool(instance_id, host, port, db, vault_path,
                              pg_user=pg_user, pg_password=pg_password)
        async with pool.acquire() as conn:
            await conn.execute(sql, timeout=timeout_ms / 1000)
        duration_ms = int((time.monotonic() - start) * 1000)
        return {"status": "success", "duration_ms": duration_ms, "error": None}
    except asyncpg.PostgresError as e:
        duration_ms = int((time.monotonic() - start) * 1000)
        return {"status": "error", "duration_ms": duration_ms, "error": str(e)}


async def query_on_instance(
    instance_id: int,
    host: str,
    port: int,
    db: str,
    vault_path: str,
    sql: str,
    *args: Any,
    pg_user: str = "",
    pg_password: str = "",
) -> list[dict[str, Any]]:
    pool = await get_pool(instance_id, host, port, db, vault_path,
                          pg_user=pg_user, pg_password=pg_password)
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)
    return [dict(row) for row in rows]
