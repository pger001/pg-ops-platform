"""
rollback_capture.py
Before executing a destructive SQL, capture the affected object/data
and generate a rollback SQL that can undo the operation.

Supported operations:
  DROP TABLE  → save CREATE TABLE DDL + row-level INSERT statements (up to 500 rows)
  DROP VIEW   → save CREATE OR REPLACE VIEW ... AS <definition>
  DROP COLUMN → save column definition + values as UPDATE statements
  DELETE      → save affected rows as INSERT INTO ... statements (up to 500 rows)
"""

from __future__ import annotations

import json
import re
from typing import Any

from app.pgclient.pool import query_on_instance

# ── helpers ──────────────────────────────────────────────────────────────────

def _quote(val: Any) -> str:
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "TRUE" if val else "FALSE"
    if isinstance(val, (int, float)):
        return str(val)
    return "'" + str(val).replace("'", "''") + "'"


def _rows_to_inserts(table: str, rows: list[dict]) -> str:
    if not rows:
        return f"-- no rows captured for {table}"
    cols = ", ".join(rows[0].keys())
    stmts = []
    for row in rows:
        vals = ", ".join(_quote(v) for v in row.values())
        stmts.append(f"INSERT INTO {table} ({cols}) VALUES ({vals});")
    return "\n".join(stmts)


# ── DROP TABLE ────────────────────────────────────────────────────────────────

_TABLE_DDL_SQL = """
SELECT
    'CREATE TABLE ' || quote_ident(n.nspname) || '.' || quote_ident(c.relname) || ' (' ||
    string_agg(
        quote_ident(a.attname) || ' ' ||
        pg_catalog.format_type(a.atttypid, a.atttypmod) ||
        CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END,
        ', ' ORDER BY a.attnum
    ) || ');' AS ddl
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'r'
GROUP BY n.nspname, c.relname
"""

async def capture_drop_table(
    instance_id: int, host: str, port: int,
    db_name: str, vault_path: str,
    schema_name: str, table_name: str,
    pg_user: str = "", pg_password: str = "",
) -> tuple[str, str]:
    """Returns (target_object, rollback_sql)"""
    target = f"{schema_name}.{table_name}"

    # 1. DDL
    ddl_rows = await query_on_instance(
        instance_id, host, port, db_name, vault_path,
        _TABLE_DDL_SQL, schema_name, table_name,
        pg_user=pg_user, pg_password=pg_password,
    )
    ddl = ddl_rows[0]["ddl"] if ddl_rows else f"-- DDL not found for {target}"

    # 2. Data (up to 500 rows)
    try:
        data_rows = await query_on_instance(
            instance_id, host, port, db_name, vault_path,
            f'SELECT * FROM {target} LIMIT 500',
            pg_user=pg_user, pg_password=pg_password,
        )
        inserts = _rows_to_inserts(target, data_rows)
        row_note = f"-- {len(data_rows)} rows captured" + (
            " (limited to 500)" if len(data_rows) == 500 else ""
        )
    except Exception as e:
        inserts = f"-- could not capture data: {e}"
        row_note = ""

    rollback = "\n\n".join(filter(None, [
        f"-- ROLLBACK: recreate table {target}",
        ddl,
        row_note,
        inserts,
    ]))
    return target, rollback


# ── DROP VIEW ─────────────────────────────────────────────────────────────────

async def capture_drop_view(
    instance_id: int, host: str, port: int,
    db_name: str, vault_path: str,
    schema_name: str, view_name: str,
    pg_user: str = "", pg_password: str = "",
) -> tuple[str, str]:
    target = f"{schema_name}.{view_name}"
    rows = await query_on_instance(
        instance_id, host, port, db_name, vault_path,
        "SELECT definition FROM pg_views WHERE schemaname=$1 AND viewname=$2",
        schema_name, view_name,
        pg_user=pg_user, pg_password=pg_password,
    )
    if rows:
        defn = rows[0]["definition"].strip().rstrip(";")
        rollback = (
            f"-- ROLLBACK: recreate view {target}\n"
            f"CREATE OR REPLACE VIEW {target} AS\n{defn};"
        )
    else:
        rollback = f"-- view {target} definition not found"
    return target, rollback


# ── DROP COLUMN ───────────────────────────────────────────────────────────────

_COL_DEF_SQL = """
SELECT
    quote_ident(a.attname) AS col_name,
    pg_catalog.format_type(a.atttypid, a.atttypmod) AS col_type,
    a.attnotnull AS not_null
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
WHERE n.nspname = $1 AND c.relname = $2 AND a.attname = $3
"""

async def capture_drop_column(
    instance_id: int, host: str, port: int,
    db_name: str, vault_path: str,
    schema_name: str, table_name: str, col_name: str,
    pg_user: str = "", pg_password: str = "",
) -> tuple[str, str]:
    target = f"{schema_name}.{table_name}.{col_name}"

    col_rows = await query_on_instance(
        instance_id, host, port, db_name, vault_path,
        _COL_DEF_SQL, schema_name, table_name, col_name,
        pg_user=pg_user, pg_password=pg_password,
    )
    if not col_rows:
        return target, f"-- column {target} not found"

    col = col_rows[0]
    not_null = " NOT NULL" if col["not_null"] else ""
    add_col = (
        f"-- ROLLBACK: restore column {target}\n"
        f"ALTER TABLE {schema_name}.{table_name}\n"
        f"  ADD COLUMN {col['col_name']} {col['col_type']}{not_null};"
    )

    # Capture existing values as UPDATE
    try:
        data = await query_on_instance(
            instance_id, host, port, db_name, vault_path,
            f"SELECT ctid, {col_name} FROM {schema_name}.{table_name} LIMIT 500",
            pg_user=pg_user, pg_password=pg_password,
        )
        if data:
            updates = "\n".join(
                f"UPDATE {schema_name}.{table_name} SET {col_name}={_quote(r[col_name])} WHERE ctid='{r['ctid']}'::tid;"
                for r in data
            )
            note = f"-- {len(data)} row values captured"
        else:
            updates, note = "", "-- table is empty"
    except Exception as e:
        updates, note = "", f"-- could not capture data: {e}"

    rollback = "\n".join(filter(None, [add_col, note, updates]))
    return target, rollback


# ── DELETE ────────────────────────────────────────────────────────────────────

async def capture_delete(
    instance_id: int, host: str, port: int,
    db_name: str, vault_path: str,
    schema_name: str, table_name: str, where_clause: str,
    pg_user: str = "", pg_password: str = "",
) -> tuple[str, str]:
    target = f"{schema_name}.{table_name}"
    select_sql = f"SELECT * FROM {target} WHERE {where_clause} LIMIT 500"
    try:
        rows = await query_on_instance(
            instance_id, host, port, db_name, vault_path, select_sql,
            pg_user=pg_user, pg_password=pg_password,
        )
        inserts = _rows_to_inserts(target, rows)
        note = f"-- {len(data)} rows captured" if (data := rows) else "-- no matching rows"
        if len(rows) == 500:
            note += " (limited to 500)"
        rollback = f"-- ROLLBACK: restore deleted rows in {target}\n{note}\n{inserts}"
    except Exception as e:
        rollback = f"-- could not capture DELETE target: {e}"
    return target, rollback


# ── Dispatcher ────────────────────────────────────────────────────────────────

def _extract_drop_table(sql: str) -> list[str]:
    """Extract table names from DROP TABLE [IF EXISTS] t1, t2"""
    m = re.search(
        r'DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(.+?)(?:\s+CASCADE|\s+RESTRICT|;|$)',
        sql, re.IGNORECASE | re.DOTALL,
    )
    if not m:
        return []
    return [t.strip().strip('"') for t in m.group(1).split(',')]


def _extract_drop_view(sql: str) -> list[str]:
    m = re.search(
        r'DROP\s+VIEW\s+(?:IF\s+EXISTS\s+)?(.+?)(?:\s+CASCADE|\s+RESTRICT|;|$)',
        sql, re.IGNORECASE | re.DOTALL,
    )
    if not m:
        return []
    return [t.strip().strip('"') for t in m.group(1).split(',')]


def _extract_drop_column(sql: str) -> tuple[str, str, str] | None:
    """Returns (table, schema, column) or None"""
    m = re.search(
        r'ALTER\s+TABLE\s+(?:(\w+)\.)?(\w+)\s+DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?(\w+)',
        sql, re.IGNORECASE,
    )
    if m:
        return m.group(2), m.group(1) or 'public', m.group(3)
    return None


def _extract_delete(sql: str) -> tuple[str, str, str] | None:
    """Returns (table, schema, where_clause) or None"""
    m = re.search(
        r'DELETE\s+FROM\s+(?:(\w+)\.)?(\w+)\s+WHERE\s+(.+?)(?:;|$)',
        sql, re.IGNORECASE | re.DOTALL,
    )
    if m:
        return m.group(2), m.group(1) or 'public', m.group(3).strip()
    return None


async def capture_rollback_for_sql(
    sql: str,
    instance_id: int, host: str, port: int,
    db_name: str, vault_path: str,
    default_schema: str = 'public',
    pg_user: str = "", pg_password: str = "",
) -> list[tuple[str, str]]:
    """
    Analyse the SQL and return a list of (target_object, rollback_sql) pairs.
    Returns empty list if the SQL has no destructive operations.
    """
    sql_upper = sql.upper()
    results: list[tuple[str, str]] = []

    # DROP TABLE
    if 'DROP TABLE' in sql_upper:
        for name in _extract_drop_table(sql):
            parts = name.split('.')
            schema, table = (parts[0], parts[1]) if len(parts) == 2 else (default_schema, parts[0])
            try:
                results.append(await capture_drop_table(
                    instance_id, host, port, db_name, vault_path, schema, table,
                    pg_user=pg_user, pg_password=pg_password,
                ))
            except Exception as e:
                results.append((name, f"-- capture failed: {e}"))

    # DROP VIEW
    elif 'DROP VIEW' in sql_upper:
        for name in _extract_drop_view(sql):
            parts = name.split('.')
            schema, view = (parts[0], parts[1]) if len(parts) == 2 else (default_schema, parts[0])
            try:
                results.append(await capture_drop_view(
                    instance_id, host, port, db_name, vault_path, schema, view,
                    pg_user=pg_user, pg_password=pg_password,
                ))
            except Exception as e:
                results.append((name, f"-- capture failed: {e}"))

    # DROP COLUMN
    elif 'DROP COLUMN' in sql_upper:
        info = _extract_drop_column(sql)
        if info:
            table, schema, col = info
            try:
                results.append(await capture_drop_column(
                    instance_id, host, port, db_name, vault_path, schema, table, col,
                    pg_user=pg_user, pg_password=pg_password,
                ))
            except Exception as e:
                results.append((f"{schema}.{table}.{col}", f"-- capture failed: {e}"))

    # DELETE ... WHERE
    elif 'DELETE' in sql_upper and 'WHERE' in sql_upper:
        info = _extract_delete(sql)
        if info:
            table, schema, where = info
            try:
                results.append(await capture_delete(
                    instance_id, host, port, db_name, vault_path, schema, table, where,
                    pg_user=pg_user, pg_password=pg_password,
                ))
            except Exception as e:
                results.append((f"{schema}.{table}", f"-- capture failed: {e}"))

    return results
