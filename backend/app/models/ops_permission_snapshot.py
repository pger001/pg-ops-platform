from datetime import datetime

from sqlalchemy import ARRAY, BigInteger, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class PermissionSnapshot(Base):
    __tablename__ = "ops_permission_snapshot"
    __table_args__ = (
        Index("ix_perm_snapshot_schema_at", "schema_id", "snapshot_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    schema_id: Mapped[int] = mapped_column(ForeignKey("ops_schema.id"), nullable=False)
    object_type: Mapped[str] = mapped_column(String(32), nullable=False)
    object_name: Mapped[str] = mapped_column(String(256), nullable=False)
    owner: Mapped[str | None] = mapped_column(String(128))
    grantee: Mapped[str | None] = mapped_column(String(128))
    privileges: Mapped[list[str] | None] = mapped_column(ARRAY(String))
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    snapshot_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    schema: Mapped["OpsSchema"] = relationship(back_populates="permission_snapshots")  # noqa: F821
