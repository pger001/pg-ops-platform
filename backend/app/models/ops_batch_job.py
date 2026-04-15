from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class BatchJob(Base):
    __tablename__ = "ops_batch_job"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    sql_text: Mapped[str] = mapped_column(Text, nullable=False)
    risk_level: Mapped[str | None] = mapped_column(String(16))
    targets: Mapped[dict | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(32), default="queued")
    created_by: Mapped[str] = mapped_column(String(128), nullable=False)
    approved_by: Mapped[str | None] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    results: Mapped[list["BatchJobResult"]] = relationship(back_populates="job")


class BatchJobResult(Base):
    __tablename__ = "ops_batch_job_result"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    job_id: Mapped[int] = mapped_column(ForeignKey("ops_batch_job.id"), nullable=False)
    schema_id: Mapped[int | None] = mapped_column(ForeignKey("ops_schema.id"))
    status: Mapped[str] = mapped_column(String(32), default="pending")
    error_msg: Mapped[str | None] = mapped_column(Text)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    executed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    job: Mapped["BatchJob"] = relationship(back_populates="results")
