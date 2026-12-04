from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status

from app.modules.auth.dependencies import get_current_user, require_admin
from app.modules.equipment.dependencies import get_equipment_service
from app.modules.equipment.schemas import (
    EquipmentCreate,
    EquipmentResponse,
    EquipmentUpdate,
)
from app.modules.equipment.services import EquipmentService

router = APIRouter(prefix="/equipment", tags=["Equipment"])


@router.get("", response_model=list[EquipmentResponse])
@router.get("/", response_model=list[EquipmentResponse], include_in_schema=False)
async def list_equipment(
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    _user=Depends(get_current_user),
    service: EquipmentService = Depends(get_equipment_service),
) -> list[EquipmentResponse]:
    return await service.list_equipment(
        search=search,
        category=category,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/{equipment_id}", response_model=EquipmentResponse)
async def get_equipment(
    equipment_id: int,
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    _user=Depends(get_current_user),
    service: EquipmentService = Depends(get_equipment_service),
) -> EquipmentResponse:
    return await service.get_equipment(
        equipment_id, start_date=start_date, end_date=end_date
    )


@router.post("", response_model=EquipmentResponse, status_code=status.HTTP_201_CREATED)
@router.post(
    "/",
    response_model=EquipmentResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
async def create_equipment(
    payload: EquipmentCreate,
    _admin=Depends(require_admin),
    service: EquipmentService = Depends(get_equipment_service),
) -> EquipmentResponse:
    return await service.create_equipment(payload)


@router.patch("/{equipment_id}", response_model=EquipmentResponse)
async def update_equipment(
    equipment_id: int,
    payload: EquipmentUpdate,
    _admin=Depends(require_admin),
    service: EquipmentService = Depends(get_equipment_service),
) -> EquipmentResponse:
    return await service.update_equipment(equipment_id, payload)


@router.delete("/{equipment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_equipment(
    equipment_id: int,
    _admin=Depends(require_admin),
    service: EquipmentService = Depends(get_equipment_service),
) -> Response:
    await service.delete_equipment(equipment_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
