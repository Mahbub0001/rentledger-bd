from datetime import date

from app.core.exceptions import BadRequestError, ConflictError, NotFoundError
from app.modules.equipment.models import Equipment
from app.modules.equipment.repositories import EquipmentRepository
from app.modules.equipment.schemas import (
    EquipmentCreate,
    EquipmentResponse,
    EquipmentUpdate,
)


def _resolve_date_range(
    start_date: date | None, end_date: date | None
) -> tuple[date, date]:
    if start_date is None and end_date is None:
        today = date.today()
        return today, today
    resolved_start = start_date or end_date
    resolved_end = end_date or start_date
    assert resolved_start is not None and resolved_end is not None
    if resolved_end < resolved_start:
        raise BadRequestError("end_date cannot be earlier than start_date")
    return resolved_start, resolved_end


def _to_response(eq: Equipment, available_quantity: int) -> EquipmentResponse:
    return EquipmentResponse(
        id=eq.id,
        name=eq.name,
        sku=eq.sku,
        category=eq.category,
        total_quantity=eq.total_quantity,
        daily_rate_bdt=eq.daily_rate_bdt,
        deposit_per_unit_bdt=eq.deposit_per_unit_bdt,
        late_fee_per_day_bdt=eq.late_fee_per_day_bdt,
        replacement_cost_bdt=eq.replacement_cost_bdt,
        available_quantity=available_quantity,
        created_at=eq.created_at,
    )


class EquipmentService:
    def __init__(self, repo: EquipmentRepository) -> None:
        self.repo = repo

    async def list_equipment(
        self,
        search: str | None = None,
        category: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[EquipmentResponse]:
        window_start, window_end = _resolve_date_range(start_date, end_date)
        items = await self.repo.list_equipment(search=search, category=category)
        if not items:
            return []
        booked_map = await self.repo.get_booked_quantities(
            [item.id for item in items], window_start, window_end
        )
        return [
            _to_response(item, max(0, item.total_quantity - booked_map.get(item.id, 0)))
            for item in items
        ]

    async def get_equipment(
        self,
        equipment_id: int,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> EquipmentResponse:
        window_start, window_end = _resolve_date_range(start_date, end_date)
        eq = await self.repo.get_by_id(equipment_id)
        if eq is None:
            raise NotFoundError(f"Equipment {equipment_id} not found")
        booked_map = await self.repo.get_booked_quantities(
            [eq.id], window_start, window_end
        )
        avail = max(0, eq.total_quantity - booked_map.get(eq.id, 0))
        return _to_response(eq, avail)

    async def create_equipment(self, payload: EquipmentCreate) -> EquipmentResponse:
        sku = payload.sku.strip()
        existing = await self.repo.get_by_sku(sku)
        if existing is not None:
            raise ConflictError(f"Equipment with SKU '{sku}' already exists")

        eq = Equipment(
            name=payload.name.strip(),
            sku=sku,
            category=payload.category.strip(),
            total_quantity=payload.total_quantity,
            daily_rate_bdt=payload.daily_rate_bdt,
            deposit_per_unit_bdt=payload.deposit_per_unit_bdt,
            late_fee_per_day_bdt=payload.late_fee_per_day_bdt,
            replacement_cost_bdt=payload.replacement_cost_bdt,
        )
        created = await self.repo.create(eq)
        return _to_response(created, created.total_quantity)

    async def update_equipment(
        self, equipment_id: int, payload: EquipmentUpdate
    ) -> EquipmentResponse:
        eq = await self.repo.get_by_id(equipment_id)
        if eq is None:
            raise NotFoundError(f"Equipment {equipment_id} not found")

        updates = payload.model_dump(exclude_unset=True)
        if "sku" in updates and updates["sku"] is not None:
            new_sku = updates["sku"].strip()
            if new_sku != eq.sku:
                dup = await self.repo.get_by_sku(new_sku)
                if dup is not None:
                    raise ConflictError(f"Equipment with SKU '{new_sku}' already exists")
            updates["sku"] = new_sku

        for str_field in ("name", "category"):
            if str_field in updates and updates[str_field] is not None:
                updates[str_field] = updates[str_field].strip()

        updated = await self.repo.update(eq, updates)
        today = date.today()
        booked_map = await self.repo.get_booked_quantities([updated.id], today, today)
        avail = max(0, updated.total_quantity - booked_map.get(updated.id, 0))
        return _to_response(updated, avail)

    async def delete_equipment(self, equipment_id: int) -> None:
        eq = await self.repo.get_by_id(equipment_id)
        if eq is None:
            raise NotFoundError(f"Equipment {equipment_id} not found")
        if await self.repo.has_bookings(equipment_id):
            raise ConflictError("Cannot delete equipment with existing bookings")
        await self.repo.delete(eq)
