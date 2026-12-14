from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy import CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column

from app.database.connection import Base


class HumanClaimReview(Base):
    __tablename__ = "human_claim_reviews"


    __table_args__ = (
        CheckConstraint("claim_revision >= 1", name="ck_human_review_revision_positive"),
        Index("ix_human_reviews_claim_revision", "claim_id", "claim_revision"),
    )

    claim_revision: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default="1",
    )

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        index=True,
    )

    claim_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("claims.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    review_status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    reviewer_note: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    reviewed_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        nullable=False,
    )