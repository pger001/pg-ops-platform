from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ops_instance import OpsInstance
from app.models.ops_permission_snapshot import PermissionSnapshot
from app.models.ops_schema import OpsSchema


async def get_schema_list(db: AsyncSession, instance_id: int | None = None) -> list[dict]:
    stmt = select(OpsSchema, OpsInstance).join(OpsInstance, OpsSchema.instance_id == OpsInstance.id)
    if instance_id is not None:
        stmt = stmt.where(OpsSchema.instance_id == instance_id)
    result = await db.execute(stmt)
    rows = result.all()
    return [
        {
            "id": schema.id,
            "instance_id": schema.instance_id,
            "instance_name": instance.name,
            "env": instance.env,
            "db_name": schema.db_name,
            "schema_name": schema.schema_name,
            "pg_user": schema.pg_user,
            "owner_email": schema.owner_email,
            "status": schema.status,
            "created_at": schema.created_at,
        }
        for schema, instance in rows
    ]


async def get_schema_permissions(db: AsyncSession, schema_id: int) -> dict:
    """Return latest permission snapshot grouped by object_type."""
    # Get the latest snapshot_at for this schema
    latest_snap = await db.execute(
        text(
            "SELECT MAX(snapshot_at) FROM ops_permission_snapshot WHERE schema_id = :sid"
        ).bindparams(sid=schema_id)
    )
    latest_at = latest_snap.scalar()

    result: dict = {
        "schema_id": schema_id,
        "tables": [],
        "views": [],
        "sequences": [],
        "default_privs": [],
        "roles": [],
    }

    if latest_at is None:
        return result

    rows = await db.execute(
        select(PermissionSnapshot).where(
            PermissionSnapshot.schema_id == schema_id,
            PermissionSnapshot.snapshot_at == latest_at,
        )
    )
    snapshots = rows.scalars().all()

    grouped: dict[str, dict] = {}
    for snap in snapshots:
        key = (snap.object_type, snap.object_name)
        if key not in grouped:
            grouped[key] = {
                "object_name": snap.object_name,
                "object_type": snap.object_type,
                "owner": snap.owner,
                "privileges": [],
                "size_bytes": snap.size_bytes,
            }
        if snap.grantee:
            grouped[key]["privileges"].append(
                {"grantee": snap.grantee, "privileges": snap.privileges or []}
            )

    for (obj_type, _), obj in grouped.items():
        if obj_type == "TABLE":
            result["tables"].append(obj)
        elif obj_type == "VIEW":
            result["views"].append(obj)
        elif obj_type == "SEQUENCE":
            result["sequences"].append(obj)

    return result
