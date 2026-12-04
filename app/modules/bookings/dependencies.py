from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.modules.bookings.repositories import BookingRepository
from app.modules.bookings.services import BookingService
from app.modules.customers.dependencies import get_customer_repository
from app.modules.customers.repositories import CustomerRepository
from app.modules.equipment.dependencies import get_equipment_repository
from app.modules.equipment.repositories import EquipmentRepository


def get_booking_repository(db: AsyncSession = Depends(get_db)) -> BookingRepository:
    return BookingRepository(db)


def get_booking_service(
    repo: BookingRepository = Depends(get_booking_repository),
    equipment_repo: EquipmentRepository = Depends(get_equipment_repository),
    customer_repo: CustomerRepository = Depends(get_customer_repository),
) -> BookingService:
    return BookingService(repo, equipment_repo, customer_repo)
