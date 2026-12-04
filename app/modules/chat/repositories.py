from datetime import date
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.bookings.repositories import BookingRepository
from app.modules.bookings.services import BookingService
from app.modules.equipment.repositories import EquipmentRepository
from app.modules.equipment.services import EquipmentService


def _parse_iso_date(value: str | None, default: date) -> date | None:
    if not value or not str(value).strip():
        return default
    try:
        return date.fromisoformat(str(value).strip())
    except ValueError:
        return None


class ChatRepository:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.equipment_service = EquipmentService(EquipmentRepository(db))
        self.booking_repo = BookingRepository(db)

    async def check_equipment_availability(
        self,
        equipment_query: str = "",
        start_date: str | None = None,
        end_date: str | None = None,
    ) -> dict[str, Any]:
        today = date.today()
        parsed_start = _parse_iso_date(start_date, today)
        parsed_end = _parse_iso_date(end_date, parsed_start or today)
        if parsed_start is None or parsed_end is None:
            return {"error": "Invalid date format. Use YYYY-MM-DD."}
        if parsed_end < parsed_start:
            return {"error": "end_date cannot be earlier than start_date."}

        items = await self.equipment_service.list_equipment(
            search=equipment_query.strip() or None,
            start_date=parsed_start,
            end_date=parsed_end,
        )
        return {
            "start_date": parsed_start.isoformat(),
            "end_date": parsed_end.isoformat(),
            "count": len(items),
            "equipment": [
                {
                    "id": item.id,
                    "name": item.name,
                    "sku": item.sku,
                    "category": item.category,
                    "total_quantity": item.total_quantity,
                    "available_quantity": item.available_quantity,
                    "daily_rate_bdt": item.daily_rate_bdt,
                    "deposit_per_unit_bdt": item.deposit_per_unit_bdt,
                    "late_fee_per_day_bdt": item.late_fee_per_day_bdt,
                    "replacement_cost_bdt": item.replacement_cost_bdt,
                }
                for item in items
            ],
        }

    async def calculate_booking_settlement(
        self,
        booking_code: str,
        actual_return_date: str | None = None,
        damage_charge_bdt: int = 0,
    ) -> dict[str, Any]:
        clean_code = booking_code.strip()
        if not clean_code:
            return {"error": "booking_code is required."}

        booking = await self.booking_repo.get_by_code(clean_code)
        if booking is None and clean_code.isdigit():
            booking = await self.booking_repo.get_by_id(int(clean_code))
        if booking is None:
            return {"error": f"Booking '{clean_code}' not found."}

        return_dt = _parse_iso_date(actual_return_date, date.today())
        if return_dt is None:
            return {"error": "Invalid actual_return_date format. Use YYYY-MM-DD."}

        calc = BookingService.compute_settlement(
            booking=booking,
            actual_return_date=return_dt,
            damage_charge_bdt=max(0, int(damage_charge_bdt or 0)),
        )

        return {
            "booking_code": calc.booking_code,
            "customer_name": booking.customer.name if booking.customer else None,
            "status": booking.status,
            "start_date": booking.start_date.isoformat(),
            "end_date": booking.end_date.isoformat(),
            "actual_return_date": calc.actual_return_date.isoformat(),
            "booked_days": calc.booked_days,
            "late_days": calc.late_days,
            "rental_charge_bdt": calc.rental_charge_bdt,
            "late_fee_bdt": calc.late_fee_bdt,
            "damage_charge_bdt": calc.damage_charge_bdt,
            "deposit_applied_bdt": calc.deposit_applied_bdt,
            "net_payable_bdt": calc.net_payable_bdt,
            "settlement_summary": (
                f"Customer pays extra BDT {calc.net_payable_bdt}"
                if calc.net_payable_bdt >= 0
                else f"Refund to customer BDT {abs(calc.net_payable_bdt)}"
            ),
            "items": [
                {
                    "equipment_name": item.equipment.name if item.equipment else f"#{item.equipment_id}",
                    "quantity": item.quantity,
                    "unit_daily_rate_bdt": item.unit_daily_rate_bdt,
                    "unit_late_fee_bdt": item.unit_late_fee_bdt,
                }
                for item in booking.items
            ],
        }

    async def list_active_bookings(
        self,
        status: str | None = None,
        search: str | None = None,
    ) -> dict[str, Any]:
        bookings = await self.booking_repo.list_bookings(
            search=search.strip() if search else None,
            status=status.strip() if status else None,
        )
        if not status:
            bookings = [
                b for b in bookings if b.status in {"confirmed", "checked_out"}
            ]

        today = date.today()
        return {
            "count": len(bookings),
            "bookings": [
                {
                    "id": b.id,
                    "booking_code": b.booking_code,
                    "customer_name": b.customer.name if b.customer else None,
                    "customer_phone": b.customer.phone if b.customer else None,
                    "start_date": b.start_date.isoformat(),
                    "end_date": b.end_date.isoformat(),
                    "status": b.status,
                    "is_overdue": b.status == "checked_out" and b.end_date < today,
                    "deposit_paid_bdt": b.deposit_paid_bdt,
                    "items": [
                        {
                            "equipment_name": item.equipment.name if item.equipment else f"#{item.equipment_id}",
                            "quantity": item.quantity,
                        }
                        for item in b.items
                    ],
                }
                for b in bookings
            ],
        }
