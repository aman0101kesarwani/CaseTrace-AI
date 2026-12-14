from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.connection import Base


class DateCorrection(Base):
    __tablename__ = "date_corrections"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
    )

    extracted_date_id: Mapped[int] = mapped_column(
        ForeignKey("extracted_dates.id", ondelete="CASCADE"),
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

    corrected_at: Mapped[datetime] = mapped_column(
        DateTime,
        server_default=func.now(),
        nullable=False,
    )