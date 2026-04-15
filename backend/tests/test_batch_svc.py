import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app

# Use a fixed dev JWT (sub=testuser, exp=9999999999, signed with the default secret)
TEST_TOKEN = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"
    ".eyJzdWIiOiJ0ZXN0dXNlciIsImV4cCI6OTk5OTk5OTk5OX0"
    ".vzkt-4mjUnU0O6o0OqelwB7YvhukbkYmuT7asTP4bc8"
)
AUTH = {"Authorization": f"Bearer {TEST_TOKEN}"}


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c


async def test_analyze_drop_returns_block(client: AsyncClient):
    resp = await client.post(
        "/api/v1/batch/analyze",
        json={"sql_text": "DROP TABLE t;", "schema_ids": []},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["blocked"] is True
    assert body["risks"][0]["level"] == "block"


async def test_analyze_create_index_returns_warn(client: AsyncClient):
    resp = await client.post(
        "/api/v1/batch/analyze",
        json={"sql_text": "CREATE INDEX idx ON orders(status);", "schema_ids": []},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["blocked"] is False
    assert any(r["level"] == "warn" for r in body["risks"])


async def test_analyze_safe_sql_no_risk(client: AsyncClient):
    resp = await client.post(
        "/api/v1/batch/analyze",
        json={"sql_text": "ALTER TABLE orders ADD COLUMN note TEXT;", "schema_ids": []},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["blocked"] is False
    assert len(body["risks"]) == 0


async def test_submit_blocked_sql_rejected(client: AsyncClient):
    resp = await client.post(
        "/api/v1/batch/submit",
        json={"sql_text": "DROP TABLE t;", "schema_ids": []},
        headers=AUTH,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "rejected"


async def test_submit_safe_sql_queued(client: AsyncClient):
    resp = await client.post(
        "/api/v1/batch/submit",
        json={"sql_text": "ALTER TABLE orders ADD COLUMN note2 TEXT;", "schema_ids": []},
        headers=AUTH,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] in ("queued", "pending_approval")


async def test_health_endpoint(client: AsyncClient):
    resp = await client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


async def test_list_instances_requires_auth(client: AsyncClient):
    resp = await client.get("/api/v1/instances")
    assert resp.status_code == 401


async def test_list_instances_with_auth(client: AsyncClient):
    resp = await client.get("/api/v1/instances", headers=AUTH)
    assert resp.status_code == 200
    body = resp.json()
    assert "items" in body
    assert "total" in body
