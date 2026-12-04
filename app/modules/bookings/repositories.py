from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.bookings.models import Booking, BookingItem, RentalTransaction
from app.modules.customers.models import Customer


class BookingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    def _base_query(self):
        return select(Booking).options(
            selectinload(Booking.customer),
            selectinload(Booking.items).selectinload(BookingItem.equipment),
            selectinload(Booking.transaction),
        )

    async def list_bookings(
        self, search: str | None = None, status: str | None = None
    ) -> list[Booking]:
        stmt = self._base_query().order_by(Booking.id.desc())
        if search:
            pattern = f"%{search.strip()}%"
            stmt = stmt.join(Customer, Booking.customer_id == Customer.id).where(
                or_(
                    Booking.booking_code.ilike(pattern),
                    Customer.name.ilike(pattern),
                    Customer.phone.ilike(pattern),
                )
            )
        if status:
            stmt = stmt.where(Booking.status == status.strip())
        result = await self.session.execute(stmt)
        return list(result.scalars().unique().all())

    async def get_by_id(self, booking_id: int) -> Booking | None:
        result = await self.session.execute(
            self._base_query().where(Booking.id == booking_id)
        )
        return result.scalar_one_or_none()

    async def get_by_code(self, booking_code: str) -> Booking | None:
        result = await self.session.execute(
            self._base_query().where(Booking.booking_code == booking_code.strip())
        )
        return result.scalar_one_or_none()

    async def get_next_booking_code(self, year: int) -> str:
        prefix = f"BK-{year}-"
        result = await self.session.execute(
            select(Booking.booking_code).where(Booking.booking_code.like(f"{prefix}%"))
        )
        max_seq = 0
        for code in result.scalars().all():
            suffix = code.removeprefix(prefix)
            if suffix.isdigit():
                max_seq = max(max_seq, int(suffix))
        return f"{prefix}{max_seq + 1:03d}"

    async def create(self, booking: Booking) -> Booking:
        self.session.add(booking)
        await self.session.commit()
        created = await self.get_by_id(booking.id)
        assert created is not None
        return created

    async def update(self, booking: Booking, updates: dict) -> Booking:
        for key, value in updates.items():
            setattr(booking, key, value)
        await self.session.commit()
        updated = await self.get_by_id(booking.id)
        assert updated is not None
        return updated

    async def settle(
        self, booking: Booking, transaction: RentalTransaction
    ) -> Booking:
        booking.status = "returned"
        self.session.add(transaction)
        await self.session.commit()
        settled = await self.get_by_id(booking.id)
        assert settled is not None
        return settled

    async def delete(self, booking: Booking) -> None:
        await self.session.delete(booking)
        await self.session.commit()
