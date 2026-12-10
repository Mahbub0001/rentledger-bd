from fastapi import APIRouter, Depends, Query, Response, status

from app.modules.auth.dependencies import get_current_user, require_admin
from app.modules.bookings.dependencies import get_booking_service


from app.modules.bookings.schemas import (
    BookingCreate,
    BookingResponse,
    BookingSettleRequest,
    BookingUpdate,
)
from app.modules.bookings.services import BookingService

router = APIRouter(prefix="/bookings", tags=["Bookings"])


@router.get("", response_model=list[BookingResponse])
@router.get("/", response_model=list[BookingResponse], include_in_schema=False)
async def list_bookings(
    search: str | None = Query(default=None),
    status: str | None = Query(default=None),
    _user=Depends(get_current_user),
    service: BookingService = Depends(get_booking_service),
) -> list[BookingResponse]:
    return await service.list_bookings(search=search, status=status)


@router.get("/{booking_id}", response_model=BookingResponse)
async def get_booking(
    booking_id: int,
    _user=Depends(get_current_user),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    return await service.get_booking(booking_id)


@router.post("", response_model=BookingResponse, status_code=status.HTTP_201_CREATED)
@router.post(
    "/",
    response_model=BookingResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
async def create_booking(
    payload: BookingCreate,
    _admin=Depends(require_admin),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    return await service.create_booking(payload)


@router.patch("/{booking_id}", response_model=BookingResponse)
async def update_booking(
    booking_id: int,
    payload: BookingUpdate,
    _admin=Depends(require_admin),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    return await service.update_booking(booking_id, payload)


@router.delete("/{booking_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_booking(
    booking_id: int,
    _admin=Depends(require_admin),
    service: BookingService = Depends(get_booking_service),
) -> Response:
    await service.delete_booking(booking_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)



@router.post("/{booking_id}/settle", response_model=BookingResponse)
async def settle_booking(
    booking_id: int,
    payload: BookingSettleRequest,
    _admin=Depends(require_admin),
    service: BookingService = Depends(get_booking_service),
) -> BookingResponse:
    return await service.settle_booking(booking_id, payload)
