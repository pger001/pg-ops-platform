from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import INET
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class AuditLog(Base):
    __tablename__ = "ops_audit_log"
    __table_args__ = (
        Index("ix_audit_schema_at", "schema_id", "executed_at"),
        Index("ix_audit_optype_at", "op_type", "executed_at"),
        Index("ix_audit_operator_at", "operator", "executed_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    instance_id: Mapped[int | None] = mapped_column(ForeignKey("ops_instance.id"))
    schema_id: Mapped[int | None] = mapped_column(ForeignKey("ops_schema.id"))
    op_type: Mapped[str] = mapped_column(String(32), nullable=False)
    operator: Mapped[str] = mapped_column(String(128), nullable=False)
    client_ip: Mapped[str | None] = mapped_column(INET)
    app_name: Mapped[str | None] = mapped_column(String(128))
    session_pid: Mapped[int | None] = mapped_column(Integer)
    sql_text: Mapped[str | None] = mapped_column(Text)
    diff_before: Mapped[str | None] = mapped_column(Text)
    diff_after: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), default="success")
    risk_level: Mapped[str | None] = mapped_column(String(16))
    executed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
