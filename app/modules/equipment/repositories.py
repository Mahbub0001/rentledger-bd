from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.equipment.models import Equipment


class EquipmentRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_equipment(
        self, search: str | None = None, category: str | None = None
    ) -> list[Equipment]:
        stmt = select(Equipment).order_by(Equipment.id.asc())
        if search:
            pattern = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(Equipment.name.ilike(pattern), Equipment.sku.ilike(pattern))
            )
        if category:
            stmt = stmt.where(Equipment.category == category.strip())
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id(self, equipment_id: int) -> Equipment | None:
        result = await self.session.execute(
            select(Equipment).where(Equipment.id == equipment_id)
        )
        return result.scalar_one_or_none()

    async def get_by_ids(self, equipment_ids: list[int]) -> list[Equipment]:
        if not equipment_ids:
            return []
        result = await self.session.execute(
            select(Equipment).where(Equipment.id.in_(equipment_ids))
        )
        return list(result.scalars().all())

    async def get_by_sku(self, sku: str) -> Equipment | None:
        result = await self.session.execute(
            select(Equipment).where(Equipment.sku == sku)
        )
        return result.scalar_one_or_none()

    async def get_booked_quantities(
        self,
        equipment_ids: list[int],
        start_date: date,
        end_date: date,
        exclude_booking_id: int | None = None,
    ) -> dict[int, int]:
        if not equipment_ids:
            return {}

        from app.modules.bookings.models import Booking, BookingItem

        stmt = (
            select(
                BookingItem.equipment_id,
                func.coalesce(func.sum(BookingItem.quantity), 0),
            )
            .join(Booking, BookingItem.booking_id == Booking.id)
            .where(
                BookingItem.equipment_id.in_(equipment_ids),
                Booking.status.in_(["confirmed", "checked_out"]),
                Booking.start_date <= end_date,
                Booking.end_date >= start_date,
            )
            .group_by(BookingItem.equipment_id)
        )
        if exclude_booking_id is not None:
            stmt = stmt.where(Booking.id != exclude_booking_id)

        result = await self.session.execute(stmt)
        return {row[0]: int(row[1]) for row in result.all()}

    async def has_bookings(self, equipment_id: int) -> bool:
        from app.modules.bookings.models import BookingItem

        result = await self.session.execute(
            select(BookingItem.id)
            .where(BookingItem.equipment_id == equipment_id)
            .limit(1)
        )
        return result.scalar_one_or_none() is not None

    async def create(self, equipment: Equipment) -> Equipment:
        self.session.add(equipment)
        await self.session.commit()
        await self.session.refresh(equipment)
        return equipment

    async def update(self, equipment: Equipment, updates: dict) -> Equipment:
        for key, value in updates.items():
            setattr(equipment, key, value)
        await self.session.commit()
        await self.session.refresh(equipment)
        return equipment

    async def delete(self, equipment: Equipment) -> None:
        await self.session.delete(equipment)
        await self.session.commit()
