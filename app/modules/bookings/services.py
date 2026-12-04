from collections import defaultdict
from datetime import date

from app.core.exceptions import BadRequestError, ConflictError, NotFoundError
from app.modules.bookings.models import Booking, BookingItem, RentalTransaction
from app.modules.bookings.repositories import BookingRepository
from app.modules.bookings.schemas import (
    BookingCreate,
    BookingItemResponse,
    BookingResponse,
    BookingSettleRequest,
    BookingUpdate,
    RentalTransactionResponse,
    SettlementCalculation,
)
from app.modules.customers.repositories import CustomerRepository
from app.modules.equipment.repositories import EquipmentRepository


def _to_response(booking: Booking) -> BookingResponse:
    items = [
        BookingItemResponse(
            id=item.id,
            equipment_id=item.equipment_id,
            equipment_name=item.equipment.name if item.equipment else f"Equipment #{item.equipment_id}",
            quantity=item.quantity,
            unit_daily_rate_bdt=item.unit_daily_rate_bdt,
            unit_late_fee_bdt=item.unit_late_fee_bdt,
        )
        for item in booking.items
    ]
    settlement = (
        RentalTransactionResponse.model_validate(booking.transaction)
        if booking.transaction is not None
        else None
    )
    return BookingResponse(
        id=booking.id,
        booking_code=booking.booking_code,
        customer_id=booking.customer_id,
        customer_name=booking.customer.name if booking.customer else f"Customer #{booking.customer_id}",
        customer_phone=booking.customer.phone if booking.customer else "",
        start_date=booking.start_date,
        end_date=booking.end_date,
        status=booking.status,
        deposit_paid_bdt=booking.deposit_paid_bdt,
        created_at=booking.created_at,
        items=items,
        settlement=settlement,
    )


class BookingService:
    def __init__(
        self,
        repo: BookingRepository,
        equipment_repo: EquipmentRepository,
        customer_repo: CustomerRepository,
    ) -> None:
        self.repo = repo
        self.equipment_repo = equipment_repo
        self.customer_repo = customer_repo

    async def list_bookings(
        self, search: str | None = None, status: str | None = None
    ) -> list[BookingResponse]:
        bookings = await self.repo.list_bookings(search=search, status=status)
        return [_to_response(b) for b in bookings]

    async def get_booking(self, booking_id: int) -> BookingResponse:
        booking = await self.repo.get_by_id(booking_id)
        if booking is None:
            raise NotFoundError(f"Booking {booking_id} not found")
        return _to_response(booking)

    async def get_booking_by_code(self, booking_code: str) -> BookingResponse:
        booking = await self.repo.get_by_code(booking_code)
        if booking is None:
            raise NotFoundError(f"Booking '{booking_code}' not found")
        return _to_response(booking)

    async def create_booking(self, payload: BookingCreate) -> BookingResponse:
        if payload.end_date < payload.start_date:
            raise BadRequestError("End date cannot be earlier than start date")

        customer = await self.customer_repo.get_by_id(payload.customer_id)
        if customer is None:
            raise NotFoundError(f"Customer {payload.customer_id} not found")

        qty_by_eq: dict[int, int] = defaultdict(int)
        for item in payload.items:
            qty_by_eq[item.equipment_id] += item.quantity

        eq_ids = list(qty_by_eq.keys())
        equipments = await self.equipment_repo.get_by_ids(eq_ids)
        eq_map = {eq.id: eq for eq in equipments}
        for eq_id in eq_ids:
            if eq_id not in eq_map:
                raise NotFoundError(f"Equipment {eq_id} not found")

        booked_map = await self.equipment_repo.get_booked_quantities(
            eq_ids, payload.start_date, payload.end_date
        )
        for eq_id, requested_qty in qty_by_eq.items():
            eq = eq_map[eq_id]
            available = max(0, eq.total_quantity - booked_map.get(eq_id, 0))
            if requested_qty > available:
                raise ConflictError(
                    f"Insufficient availability for {eq.name}: requested {requested_qty}, available {available} for {payload.start_date} to {payload.end_date}"
                )

        booking_code = await self.repo.get_next_booking_code(date.today().year)
        booking = Booking(
            booking_code=booking_code,
            customer_id=payload.customer_id,
            start_date=payload.start_date,
            end_date=payload.end_date,
            status=payload.status,
            deposit_paid_bdt=payload.deposit_paid_bdt,
            items=[
                BookingItem(
                    equipment_id=eq_id,
                    quantity=qty,
                    unit_daily_rate_bdt=eq_map[eq_id].daily_rate_bdt,
                    unit_late_fee_bdt=eq_map[eq_id].late_fee_per_day_bdt,
                )
                for eq_id, qty in qty_by_eq.items()
            ],
        )
        created = await self.repo.create(booking)
        return _to_response(created)

    async def update_booking(
        self, booking_id: int, payload: BookingUpdate
    ) -> BookingResponse:
        booking = await self.repo.get_by_id(booking_id)
        if booking is None:
            raise NotFoundError(f"Booking {booking_id} not found")

        updates = payload.model_dump(exclude_unset=True)
        if not updates:
            return _to_response(booking)

        if booking.status == "returned" and any(
            k in updates for k in ("status", "start_date", "end_date")
        ):
            raise BadRequestError("Cannot modify dates or status of a settled booking")

        new_status = updates.get("status", booking.status)
        if new_status == "returned" and booking.transaction is None:
            raise BadRequestError("Use POST /bookings/{id}/settle to return and settle a booking")

        new_start = updates.get("start_date", booking.start_date)
        new_end = updates.get("end_date", booking.end_date)
        if new_end < new_start:
            raise BadRequestError("End date cannot be earlier than start date")

        needs_availability_check = new_status in ("confirmed", "checked_out") and (
            new_start != booking.start_date
            or new_end != booking.end_date
            or booking.status not in ("confirmed", "checked_out")
        )
        if needs_availability_check and booking.items:
            eq_ids = [item.equipment_id for item in booking.items]
            booked_map = await self.equipment_repo.get_booked_quantities(
                eq_ids, new_start, new_end, exclude_booking_id=booking.id
            )
            for item in booking.items:
                eq = item.equipment
                if eq is None:
                    continue
                available = max(0, eq.total_quantity - booked_map.get(eq.id, 0))
                if item.quantity > available:
                    raise ConflictError(
                        f"Insufficient availability for {eq.name}: requested {item.quantity}, available {available} for {new_start} to {new_end}"
                    )

        updated = await self.repo.update(booking, updates)
        return _to_response(updated)

    async def delete_booking(self, booking_id: int) -> None:
        booking = await self.repo.get_by_id(booking_id)
        if booking is None:
            raise NotFoundError(f"Booking {booking_id} not found")
        await self.repo.delete(booking)

    @staticmethod
    def compute_settlement(
        booking: Booking,
        actual_return_date: date,
        damage_charge_bdt: int = 0,
    ) -> SettlementCalculation:
        booked_days = max(1, (booking.end_date - booking.start_date).days + 1)
        late_days = max(0, (actual_return_date - booking.end_date).days)
        rental_charge_bdt = sum(
            item.quantity * item.unit_daily_rate_bdt * booked_days
            for item in booking.items
        )
        late_fee_bdt = sum(
            item.quantity * item.unit_late_fee_bdt * late_days
            for item in booking.items
        )
        damage = max(0, int(damage_charge_bdt))
        deposit_applied = booking.deposit_paid_bdt
        net_payable = rental_charge_bdt + late_fee_bdt + damage - deposit_applied
        return SettlementCalculation(
            booking_code=booking.booking_code,
            actual_return_date=actual_return_date,
            booked_days=booked_days,
            late_days=late_days,
            rental_charge_bdt=rental_charge_bdt,
            late_fee_bdt=late_fee_bdt,
            damage_charge_bdt=damage,
            deposit_applied_bdt=deposit_applied,
            net_payable_bdt=net_payable,
        )

    async def preview_settlement_by_code(
        self,
        booking_code: str,
        actual_return_date: date | None = None,
        damage_charge_bdt: int = 0,
    ) -> SettlementCalculation:
        booking = await self.repo.get_by_code(booking_code)
        if booking is None:
            raise NotFoundError(f"Booking '{booking_code}' not found")
        return self.compute_settlement(
            booking,
            actual_return_date or date.today(),
            damage_charge_bdt=damage_charge_bdt,
        )

    async def settle_booking(
        self, booking_id: int, payload: BookingSettleRequest
    ) -> BookingResponse:
        booking = await self.repo.get_by_id(booking_id)
        if booking is None:
            raise NotFoundError(f"Booking {booking_id} not found")
        if booking.status == "cancelled":
            raise BadRequestError("Cannot settle a cancelled booking")
        if booking.status == "returned" or booking.transaction is not None:
            raise ConflictError("Booking is already settled")

        actual_return = payload.actual_return_date or date.today()
        calc = self.compute_settlement(
            booking, actual_return, damage_charge_bdt=payload.damage_charge_bdt
        )
        notes = payload.damage_notes.strip() if payload.damage_notes else None
        tx = RentalTransaction(
            booking_id=booking.id,
            actual_return_date=calc.actual_return_date,
            late_days=calc.late_days,
            rental_charge_bdt=calc.rental_charge_bdt,
            late_fee_bdt=calc.late_fee_bdt,
            damage_charge_bdt=calc.damage_charge_bdt,
            deposit_applied_bdt=calc.deposit_applied_bdt,
            net_payable_bdt=calc.net_payable_bdt,
            damage_notes=notes or None,
        )
        settled = await self.repo.settle(booking, tx)
        return _to_response(settled)
