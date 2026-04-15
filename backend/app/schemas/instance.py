from datetime import datetime
from pydantic import BaseModel


class InstanceCreate(BaseModel):
    name: str
    host: str
    port: int = 5432
    env: str
    vault_path: str = ""
    pg_user: str = ""
    pg_password: str = ""


class InstanceUpdate(BaseModel):
    name: str | None = None
    host: str | None = None
    port: int | None = None
    env: str | None = None
    vault_path: str | None = None
    pg_user: str | None = None
    pg_password: str | None = None   # 空字符串表示不修改，非空则更新


class InstanceResponse(BaseModel):
    model_config = {"from_attributes": True}

    id: int
    name: str
    host: str
    port: int
    env: str
    vault_path: str
    pg_user: str | None
    status: str
    created_at: datetime
    # pg_password 不返回给前端


class InstanceListResponse(BaseModel):
    items: list[InstanceResponse]
    total: int
