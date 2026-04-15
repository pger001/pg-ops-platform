import asyncio
import time

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.models.ops_instance import OpsInstance
from app.pgclient.pool import reset_pool
from app.schemas.instance import InstanceCreate, InstanceListResponse, InstanceResponse, InstanceUpdate

router = APIRouter(tags=["instances"])


async def _probe_connection(instance: OpsInstance) -> tuple[bool, str, int]:
    """尝试连接实例，返回 (ok, message, latency_ms)。超时 5 秒。"""
    import os
    user = instance.pg_user or ""
    password = instance.pg_password or ""
    if not user:
        key = (instance.vault_path or "").upper().replace("-", "_")
        user = os.environ.get(f"PG_CRED_{key}_USER", "")
        password = os.environ.get(f"PG_CRED_{key}_PASS", "")

    if not user:
        return False, "未配置用户名，无法测试连接", 0

    start = time.monotonic()
    try:
        conn = await asyncio.wait_for(
            asyncpg.connect(
                host=instance.host,
                port=instance.port,
                database="postgres",
                user=user,
                password=password,
            ),
            timeout=5,
        )
        version = await conn.fetchval("SELECT version()")
        await conn.close()
        ms = int((time.monotonic() - start) * 1000)
        short_ver = version.split(",")[0] if version else "unknown"
        return True, short_ver, ms
    except asyncio.TimeoutError:
        ms = int((time.monotonic() - start) * 1000)
        return False, f"连接超时（>{ms}ms）", ms
    except asyncpg.InvalidPasswordError:
        ms = int((time.monotonic() - start) * 1000)
        return False, "用户名或密码错误", ms
    except asyncpg.InvalidCatalogNameError:
        ms = int((time.monotonic() - start) * 1000)
        return False, "数据库不存在", ms
    except OSError as e:
        ms = int((time.monotonic() - start) * 1000)
        return False, f"无法连接到 {instance.host}:{instance.port}（{e.strerror}）", ms
    except Exception as e:
        ms = int((time.monotonic() - start) * 1000)
        try:
            raw = str(e)
            # surrogateescape bytes → replace with ?
            msg = raw.encode("utf-8", errors="replace").decode("utf-8", errors="replace")
        except Exception:
            msg = type(e).__name__
        return False, msg[:120], ms


@router.get("/instances", response_model=InstanceListResponse)
async def list_instances(
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    result = await db.execute(select(OpsInstance).order_by(OpsInstance.created_at.desc()))
    items = result.scalars().all()
    return InstanceListResponse(
        items=[InstanceResponse.model_validate(i) for i in items],
        total=len(items),
    )


@router.post("/instances", response_model=InstanceResponse, status_code=status.HTTP_201_CREATED)
async def create_instance(
    body: InstanceCreate,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    instance = OpsInstance(**body.model_dump())
    db.add(instance)
    await db.commit()
    await db.refresh(instance)
    return InstanceResponse.model_validate(instance)


@router.get("/instances/{instance_id}", response_model=InstanceResponse)
async def get_instance(
    instance_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    result = await db.execute(select(OpsInstance).where(OpsInstance.id == instance_id))
    instance = result.scalar_one_or_none()
    if not instance:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Instance not found")
    return InstanceResponse.model_validate(instance)


@router.put("/instances/{instance_id}")
async def update_instance(
    instance_id: int,
    body: InstanceUpdate,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    result = await db.execute(select(OpsInstance).where(OpsInstance.id == instance_id))
    instance = result.scalar_one_or_none()
    if not instance:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Instance not found")

    update_data = body.model_dump(exclude_none=True)
    for field, value in update_data.items():
        setattr(instance, field, value)

    await db.commit()
    await db.refresh(instance)

    # 凭证变更后重置连接池，强制用新密码重连
    await reset_pool(instance_id)

    # 保存后立即探测连接可用性
    conn_ok, conn_msg, conn_ms = await _probe_connection(instance)

    resp = InstanceResponse.model_validate(instance)
    return {
        **resp.model_dump(),
        "conn_ok": conn_ok,
        "conn_msg": conn_msg,
        "conn_ms": conn_ms,
    }


@router.get("/instances/{instance_id}/databases")
async def list_databases(
    instance_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    """查询指定实例上的所有数据库名称（连接 postgres 库，查 pg_database）。"""
    result = await db.execute(select(OpsInstance).where(OpsInstance.id == instance_id))
    instance = result.scalar_one_or_none()
    if not instance:
        raise HTTPException(status_code=404, detail="Instance not found")

    ok, msg, _ = await _probe_connection(instance)
    if not ok:
        raise HTTPException(status_code=400, detail=f"无法连接实例: {msg}")

    import os
    user = instance.pg_user or ""
    password = instance.pg_password or ""
    if not user:
        key = (instance.vault_path or "").upper().replace("-", "_")
        user = os.environ.get(f"PG_CRED_{key}_USER", "")
        password = os.environ.get(f"PG_CRED_{key}_PASS", "")

    try:
        conn = await asyncpg.connect(
            host=instance.host, port=instance.port,
            database="postgres", user=user, password=password,
            timeout=5,
        )
        rows = await conn.fetch(
            "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname"
        )
        await conn.close()
        return {"databases": [r["datname"] for r in rows]}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"查询数据库列表失败: {e}")


@router.get("/instances/{instance_id}/schemas")
async def list_db_schemas(
    instance_id: int,
    db_name: str,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    """查询指定数据库内的 schema 列表（排除系统 schema）。"""
    result = await db.execute(select(OpsInstance).where(OpsInstance.id == instance_id))
    instance = result.scalar_one_or_none()
    if not instance:
        raise HTTPException(status_code=404, detail="Instance not found")

    import os
    user = instance.pg_user or ""
    password = instance.pg_password or ""
    if not user:
        key = (instance.vault_path or "").upper().replace("-", "_")
        user = os.environ.get(f"PG_CRED_{key}_USER", "")
        password = os.environ.get(f"PG_CRED_{key}_PASS", "")

    try:
        conn = await asyncpg.connect(
            host=instance.host, port=instance.port,
            database=db_name, user=user, password=password,
            timeout=5,
        )
        rows = await conn.fetch(
            """SELECT schema_name FROM information_schema.schemata
               WHERE schema_name NOT IN ('pg_catalog','information_schema')
               AND schema_name NOT LIKE 'pg_toast%'
               AND schema_name NOT LIKE 'pg_temp%'
               ORDER BY schema_name"""
        )
        await conn.close()
        return {"schemas": [r["schema_name"] for r in rows]}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"查询 schema 列表失败: {e}")


@router.put("/instances/{instance_id}/status", response_model=InstanceResponse)
async def update_instance_status(
    instance_id: int,
    body: dict,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    result = await db.execute(select(OpsInstance).where(OpsInstance.id == instance_id))
    instance = result.scalar_one_or_none()
    if not instance:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Instance not found")
    new_status = body.get("status")
    if new_status not in ("active", "disabled"):
        raise HTTPException(status_code=400, detail="status must be 'active' or 'disabled'")
    instance.status = new_status
    await db.commit()
    await db.refresh(instance)
    return InstanceResponse.model_validate(instance)
