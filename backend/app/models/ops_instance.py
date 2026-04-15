from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class OpsInstance(Base):
    __tablename__ = "ops_instance"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    host: Mapped[str] = mapped_column(String(256), nullable=False)
    port: Mapped[int] = mapped_column(default=5432)
    env: Mapped[str] = mapped_column(String(32), nullable=False)
    vault_path: Mapped[str] = mapped_column(String(256), nullable=False, default="")
    pg_user: Mapped[str | None] = mapped_column(String(128), nullable=True)
    pg_password: Mapped[str | None] = mapped_column(String(256), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    schemas: Mapped[list["OpsSchema"]] = relationship(back_populates="instance")  # noqa: F821
