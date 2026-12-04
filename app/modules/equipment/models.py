from datetime import datetime

from sqlalchemy import DateTime, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Equipment(Base):
    __tablename__ = "equipment"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    sku: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    total_quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    daily_rate_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    deposit_per_unit_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    late_fee_per_day_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    replacement_cost_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
