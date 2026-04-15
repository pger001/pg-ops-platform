from pydantic import BaseModel


class PrivilegeItem(BaseModel):
    grantee: str
    privileges: list[str]


class ObjectPermission(BaseModel):
    object_name: str
    object_type: str
    owner: str | None = None
    privileges: list[PrivilegeItem]
    size_bytes: int | None = None


class SchemaPermissionResponse(BaseModel):
    schema_id: int
    tables: list[ObjectPermission]
    views: list[ObjectPermission]
    sequences: list[ObjectPermission]
    default_privs: list[dict]
    roles: list[dict]
