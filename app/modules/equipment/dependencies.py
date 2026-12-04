from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.modules.equipment.repositories import EquipmentRepository
from app.modules.equipment.services import EquipmentService


def get_equipment_repository(
    db: AsyncSession = Depends(get_db),
) -> EquipmentRepository:
    return EquipmentRepository(db)


def get_equipment_service(
    repo: EquipmentRepository = Depends(get_equipment_repository),
) -> EquipmentService:
    return EquipmentService(repo)
