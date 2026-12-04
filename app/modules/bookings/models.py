from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Booking(Base):
    __tablename__ = "bookings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_code: Mapped[str] = mapped_column(
        String(32), unique=True, nullable=False, index=True
    )
    customer_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("customers.id"), nullable=False, index=True
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    end_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="confirmed", index=True
    )
    deposit_paid_bdt: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    customer = relationship("Customer", lazy="selectin")
    items: Mapped[list["BookingItem"]] = relationship(
        "BookingItem",
        back_populates="booking",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    transaction: Mapped["RentalTransaction | None"] = relationship(
        "RentalTransaction",
        back_populates="booking",
        uselist=False,
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class BookingItem(Base):
    __tablename__ = "booking_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("bookings.id", ondelete="CASCADE"), nullable=False, index=True
    )
    equipment_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("equipment.id"), nullable=False, index=True
    )
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_daily_rate_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_late_fee_bdt: Mapped[int] = mapped_column(Integer, nullable=False)

    booking: Mapped["Booking"] = relationship("Booking", back_populates="items")
    equipment = relationship("Equipment", lazy="selectin")


class RentalTransaction(Base):
    __tablename__ = "rental_transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    booking_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("bookings.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    actual_return_date: Mapped[date] = mapped_column(Date, nullable=False)
    late_days: Mapped[int] = mapped_column(Integer, nullable=False)
    rental_charge_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    late_fee_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    damage_charge_bdt: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    deposit_applied_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    net_payable_bdt: Mapped[int] = mapped_column(Integer, nullable=False)
    damage_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    settled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    booking: Mapped["Booking"] = relationship("Booking", back_populates="transaction")
