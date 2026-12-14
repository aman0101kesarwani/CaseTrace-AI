from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.connection import Base


class ClaimCorrection(Base):
    __tablename__ = "claim_corrections"

    __table_args__ = (
        CheckConstraint(
            "original_revision >= 1 AND "
            "corrected_revision = original_revision + 1",
            name="ck_claim_correction_revision",
        ),
        UniqueConstraint(
            "claim_id",
            "corrected_revision",
            name="uq_claim_correction_revision",
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )

    claim_id: Mapped[int] = mapped_column(
        ForeignKey("claims.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    corrected_by: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    field_name: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )

    original_value: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )

    corrected_value: Mapped[str] = mapped_column(
        Text,
        nullable=False,
    )

    original_revision: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    corrected_revision: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    previous_status: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
    )

    previous_confidence: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
    )

    previous_reason: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    corrected_at: Mapped[datetime] = mapped_column(
        DateTime,
        server_default=func.now(),
        nullable=False,
    )
