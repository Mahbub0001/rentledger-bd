from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class BookingItemCreate(BaseModel):
    equipment_id: int
    quantity: int = Field(ge=1)


class BookingCreate(BaseModel):
    customer_id: int
    start_date: date
    end_date: date
    deposit_paid_bdt: int = Field(ge=0, default=0)
    status: Literal["confirmed", "checked_out"] = "confirmed"
    items: list[BookingItemCreate] = Field(min_length=1)


class BookingUpdate(BaseModel):
    status: Literal["confirmed", "checked_out", "returned", "cancelled"] | None = None
    start_date: date | None = None
    end_date: date | None = None
    deposit_paid_bdt: int | None = Field(default=None, ge=0)


class BookingSettleRequest(BaseModel):
    actual_return_date: date | None = None
    damage_charge_bdt: int = Field(ge=0, default=0)
    damage_notes: str | None = None


class BookingItemResponse(BaseModel):
    id: int
    equipment_id: int
    equipment_name: str
    quantity: int
    unit_daily_rate_bdt: int
    unit_late_fee_bdt: int


class RentalTransactionResponse(BaseModel):
    id: int
    booking_id: int
    actual_return_date: date
    late_days: int
    rental_charge_bdt: int
    late_fee_bdt: int
    damage_charge_bdt: int
    deposit_applied_bdt: int
    net_payable_bdt: int
    damage_notes: str | None = None
    settled_at: datetime

    model_config = ConfigDict(from_attributes=True)


class BookingResponse(BaseModel):
    id: int
    booking_code: str
    customer_id: int
    customer_name: str
    customer_phone: str
    start_date: date
    end_date: date
    status: str
    deposit_paid_bdt: int
    created_at: datetime
    items: list[BookingItemResponse]
    settlement: RentalTransactionResponse | None = None


class SettlementCalculation(BaseModel):
    booking_code: str
    actual_return_date: date
    booked_days: int
    late_days: int
    rental_charge_bdt: int
    late_fee_bdt: int
    damage_charge_bdt: int
    deposit_applied_bdt: int
    net_payable_bdt: int
