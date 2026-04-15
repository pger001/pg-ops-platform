from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class OpsSchema(Base):
    __tablename__ = "ops_schema"
    __table_args__ = (UniqueConstraint("instance_id", "db_name", "schema_name"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    instance_id: Mapped[int] = mapped_column(ForeignKey("ops_instance.id"), nullable=False)
    db_name: Mapped[str] = mapped_column(String(128), nullable=False)
    schema_name: Mapped[str] = mapped_column(String(128), nullable=False)
    pg_user: Mapped[str] = mapped_column(String(128), nullable=False)
    owner_email: Mapped[str | None] = mapped_column(String(256))
    status: Mapped[str] = mapped_column(String(32), default="active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    instance: Mapped["OpsInstance"] = relationship(back_populates="schemas")  # noqa: F821
    permission_snapshots: Mapped[list["PermissionSnapshot"]] = relationship(  # noqa: F821
        back_populates="schema"
    )
