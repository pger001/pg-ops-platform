"""
Install DDL audit event trigger on all managed databases.

Usage:
    cd backend
    python scripts/install_triggers.py
"""
import asyncio
import os
import sys
from pathlib import Path

# Ensure the backend package is importable
sys.path.insert(0, str(Path(__file__).parent.parent))

import asyncpg
from dotenv import load_dotenv
from sqlalchemy import select

load_dotenv()

SQL_FILE = Path(__file__).parent / "install_event_trigger.sql"
TRIGGER_SQL = SQL_FILE.read_text(encoding="utf-8")


async def install_on_instance(instance) -> dict:
    key = instance.vault_path.upper().replace("-", "_")
    user = os.environ.get(f"PG_CRED_{key}_USER", "")
    password = os.environ.get(f"PG_CRED_{key}_PASS", "")

    # Get all managed databases for this instance
    from sqlalchemy import select
    from app.database import AsyncSessionLocal
    from app.models.ops_schema import OpsSchema

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(OpsSchema.db_name)
            .where(OpsSchema.instance_id == instance.id)
            .distinct()
        )
        db_names = [r[0] for r in result.fetchall()]

    results = []
    for db_name in db_names:
        try:
            conn = await asyncpg.connect(
                host=instance.host,
                port=instance.port,
                database=db_name,
                user=user,
                password=password,
                timeout=10,
            )
            await conn.execute(TRIGGER_SQL)
            await conn.close()
            results.append({"db": db_name, "status": "success"})
            print(f"  [OK] {instance.name}/{db_name}")
        except Exception as e:
            results.append({"db": db_name, "status": "error", "error": str(e)})
            print(f"  [ERR] {instance.name}/{db_name}: {e}")

    return {"instance": instance.name, "results": results}


async def main():
    from app.database import AsyncSessionLocal
    from app.models.ops_instance import OpsInstance

    print("=== Installing DDL Event Triggers ===")
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(OpsInstance).where(OpsInstance.status == "active")
        )
        instances = result.scalars().all()

    if not instances:
        print("No active instances found.")
        return

    all_results = []
    for instance in instances:
        print(f"\nInstance: {instance.name} ({instance.host}:{instance.port})")
        r = await install_on_instance(instance)
        all_results.append(r)

    print("\n=== Summary ===")
    total_ok = sum(
        1 for r in all_results for res in r["results"] if res["status"] == "success"
    )
    total_err = sum(
        1 for r in all_results for res in r["results"] if res["status"] == "error"
    )
    print(f"Success: {total_ok}  Error: {total_err}")


if __name__ == "__main__":
    asyncio.run(main())
