from datetime import datetime, timezone

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ops_permission_snapshot import PermissionSnapshot
from app.pgclient.pool import query_on_instance

_TABLE_SQL = """
SELECT
    c.relname AS table_name,
    'TABLE'   AS object_type,
    pg_get_userbyid(c.relowner) AS owner,
    g.grantee,
    array_agg(g.privilege_type) FILTER (WHERE g.privilege_type IS NOT NULL) AS privileges,
    pg_total_relation_size(c.oid) AS size_bytes
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = $1
LEFT JOIN information_schema.role_table_grants g
    ON g.table_name = c.relname AND g.table_schema = $1
WHERE c.relkind = 'r'
GROUP BY c.relname, c.relowner, c.oid, g.grantee
"""

_VIEW_SQL = """
SELECT
    viewname  AS table_name,
    'VIEW'    AS object_type,
    viewowner AS owner,
    NULL      AS grantee,
    ARRAY[]::text[] AS privileges,
    0         AS size_bytes
FROM pg_views
WHERE schemaname = $1
"""

_SEQ_SQL = """
SELECT
    sequencename  AS table_name,
    'SEQUENCE'    AS object_type,
    sequenceowner AS owner,
    NULL          AS grantee,
    ARRAY[]::text[] AS privileges,
    0             AS size_bytes
FROM pg_sequences
WHERE schemaname = $1
"""


async def collect_schema_permissions(
    instance,
    db: str,
    schema_name: str,
    db_session: AsyncSession,
    schema_id: int,
) -> None:
    snapshot_at = datetime.now(timezone.utc)

    rows: list[dict] = []
    for sql in [_TABLE_SQL, _VIEW_SQL, _SEQ_SQL]:
        try:
            result = await query_on_instance(
                instance.id, instance.host, instance.port,
                db, instance.vault_path, sql, schema_name,
                pg_user=instance.pg_user or "", pg_password=instance.pg_password or "",
            )
            rows.extend(result)
        except Exception as e:
            print(f"[schema_collector] {schema_name} sql error: {e}")

    # Keep only latest 3 snapshots — delete older ones
    existing = await db_session.execute(
        select(PermissionSnapshot.snapshot_at)
        .where(PermissionSnapshot.schema_id == schema_id)
        .distinct()
        .order_by(PermissionSnapshot.snapshot_at.desc())
        .offset(2)
    )
    old_times = [r[0] for r in existing.fetchall()]
    if old_times:
        await db_session.execute(
            delete(PermissionSnapshot).where(
                PermissionSnapshot.schema_id == schema_id,
                PermissionSnapshot.snapshot_at.in_(old_times),
            )
        )

    # Bulk insert new snapshots
    for row in rows:
        snap = PermissionSnapshot(
            schema_id=schema_id,
            object_type=row.get("object_type", "TABLE"),
            object_name=row.get("table_name", ""),
            owner=row.get("owner"),
            grantee=row.get("grantee"),
            privileges=row.get("privileges") or [],
            size_bytes=row.get("size_bytes"),
            snapshot_at=snapshot_at,
        )
        db_session.add(snap)

    await db_session.commit()
