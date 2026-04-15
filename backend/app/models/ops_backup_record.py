from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class BackupRecord(Base):
    __tablename__ = "ops_backup_record"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    instance_id: Mapped[int | None] = mapped_column(ForeignKey("ops_instance.id"))
    db_name: Mapped[str] = mapped_column(String(128), nullable=False)
    schema_name: Mapped[str | None] = mapped_column(String(128))
    backup_type: Mapped[str] = mapped_column(String(32), nullable=False)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    storage_path: Mapped[str | None] = mapped_column(String(512))
    status: Mapped[str] = mapped_column(String(32), default="running")
    pitr_point: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    retain_days: Mapped[int | None] = mapped_column(Integer)
    error_msg: Mapped[str | None] = mapped_column(Text)
    # Rollback snapshot fields
    target_object: Mapped[str | None] = mapped_column(String(256))   # e.g. "public.orders"
    rollback_sql: Mapped[str | None] = mapped_column(Text)           # SQL to undo the operation
    triggered_by_job_id: Mapped[int | None] = mapped_column(BigInteger)
    executed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
