from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_db
from app.collector.schema_collector import collect_schema_permissions
from app.models.ops_instance import OpsInstance
from app.models.ops_schema import OpsSchema
from app.services import permission_svc

router = APIRouter(tags=["permissions"])


class SchemaCreate(BaseModel):
    instance_id: int
    db_name: str
    schema_name: str
    pg_user: str
    owner_email: str | None = None


@router.post("/schemas", status_code=201)
async def create_schema(
    body: SchemaCreate,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    schema = OpsSchema(**body.model_dump())
    db.add(schema)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Schema '{body.db_name}.{body.schema_name}' already exists on this instance",
        )
    await db.refresh(schema)
    rows = await permission_svc.get_schema_list(db, schema.instance_id)
    for row in rows:
        if row["id"] == schema.id:
            return row
    raise HTTPException(status_code=500, detail="Schema created but not found")


@router.get("/schemas")
async def list_schemas(
    instance_id: int | None = None,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    return await permission_svc.get_schema_list(db, instance_id)


@router.get("/schemas/{schema_id}")
async def get_schema(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    schemas = await permission_svc.get_schema_list(db)
    for s in schemas:
        if s["id"] == schema_id:
            return s
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Schema not found")


@router.post("/schemas/{schema_id}/collect", status_code=200)
async def trigger_collect(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    """手动触发指定 schema 的权限采集。"""
    schema_row = await db.execute(select(OpsSchema).where(OpsSchema.id == schema_id))
    schema = schema_row.scalar_one_or_none()
    if not schema:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Schema not found")

    inst_row = await db.execute(select(OpsInstance).where(OpsInstance.id == schema.instance_id))
    instance = inst_row.scalar_one_or_none()
    if not instance:
        raise HTTPException(status_code=404, detail="Instance not found")

    try:
        await collect_schema_permissions(instance, schema.db_name, schema.schema_name, db, schema_id)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"采集失败: {e}")

    return {"message": "采集完成", "schema_id": schema_id}


@router.get("/schemas/{schema_id}/permissions")
async def get_schema_permissions(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    return await permission_svc.get_schema_permissions(db, schema_id)


@router.get("/schemas/{schema_id}/permissions/tables")
async def get_table_permissions(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    perms = await permission_svc.get_schema_permissions(db, schema_id)
    return perms["tables"]


@router.get("/schemas/{schema_id}/permissions/views")
async def get_view_permissions(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    perms = await permission_svc.get_schema_permissions(db, schema_id)
    return perms["views"]


@router.get("/schemas/{schema_id}/permissions/sequences")
async def get_sequence_permissions(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    perms = await permission_svc.get_schema_permissions(db, schema_id)
    return perms["sequences"]


@router.get("/schemas/{schema_id}/roles")
async def get_schema_roles(
    schema_id: int,
    db: AsyncSession = Depends(get_db),
    _: str = Depends(get_current_user),
):
    """查询指定 schema 所在实例上的角色关系（pg_roles + pg_auth_members）。"""
    from app.pgclient.pool import query_on_instance

    schema_row = await db.execute(select(OpsSchema).where(OpsSchema.id == schema_id))
    schema = schema_row.scalar_one_or_none()
    if not schema:
        raise HTTPException(status_code=404, detail="Schema not found")

    inst_row = await db.execute(select(OpsInstance).where(OpsInstance.id == schema.instance_id))
    instance = inst_row.scalar_one_or_none()
    if not instance:
        raise HTTPException(status_code=404, detail="Instance not found")

    # Two separate queries to avoid asyncpg COALESCE(array_agg, ARRAY[]::text[])
    # type-inference issues. First fetch base roles, then memberships.
    sql_roles = """
        SELECT
            r.rolname,
            r.rolsuper,
            r.rolcreaterole,
            r.rolcreatedb,
            r.rolcanlogin,
            r.rolreplication,
            r.rolconnlimit
        FROM pg_roles r
        WHERE r.rolname NOT SIMILAR TO 'pg[_]%'
        ORDER BY r.rolcanlogin DESC, r.rolname
    """

    sql_members = """
        SELECT
            parent.rolname  AS group_role,
            member.rolname  AS member_role
        FROM pg_auth_members am
        JOIN pg_roles parent ON parent.oid = am.roleid
        JOIN pg_roles member ON member.oid = am.member
        WHERE parent.rolname NOT SIMILAR TO 'pg[_]%'
           OR member.rolname NOT SIMILAR TO 'pg[_]%'
    """

    try:
        role_rows = await query_on_instance(
            instance.id, instance.host, instance.port,
            schema.db_name, instance.vault_path, sql_roles,
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
        member_rows = await query_on_instance(
            instance.id, instance.host, instance.port,
            schema.db_name, instance.vault_path, sql_members,
            pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"查询角色失败: {e}")

    # Build membership maps
    members_of: dict[str, list[str]] = {}    # group → [member, ...]
    member_of: dict[str, list[str]] = {}     # role  → [group, ...]
    for mr in member_rows:
        g, m = mr["group_role"], mr["member_role"]
        members_of.setdefault(g, [])
        if m not in members_of[g]:
            members_of[g].append(m)
        member_of.setdefault(m, [])
        if g not in member_of[m]:
            member_of[m].append(g)

    return [
        {
            "rolname": row["rolname"],
            "rolsuper": row["rolsuper"],
            "rolcreaterole": row["rolcreaterole"],
            "rolcreatedb": row["rolcreatedb"],
            "rolcanlogin": row["rolcanlogin"],
            "rolreplication": row["rolreplication"],
            "rolconnlimit": row["rolconnlimit"],
            "members": sorted(members_of.get(row["rolname"], [])),
            "member_of": sorted(member_of.get(row["rolname"], [])),
        }
        for row in role_rows
    ]
