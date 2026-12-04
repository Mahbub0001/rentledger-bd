from fastapi import APIRouter, Depends, Query, Response, status

from app.modules.auth.dependencies import get_current_user, require_admin
from app.modules.customers.dependencies import get_customer_service
from app.modules.customers.schemas import (
    CustomerCreate,
    CustomerResponse,
    CustomerUpdate,
)
from app.modules.customers.services import CustomerService

router = APIRouter(prefix="/customers", tags=["Customers"])


@router.get("", response_model=list[CustomerResponse])
@router.get("/", response_model=list[CustomerResponse], include_in_schema=False)
async def list_customers(
    search: str | None = Query(default=None),
    _user=Depends(get_current_user),
    service: CustomerService = Depends(get_customer_service),
) -> list[CustomerResponse]:
    return await service.list_customers(search=search)


@router.get("/{customer_id}", response_model=CustomerResponse)
async def get_customer(
    customer_id: int,
    _user=Depends(get_current_user),
    service: CustomerService = Depends(get_customer_service),
) -> CustomerResponse:
    return await service.get_customer(customer_id)


@router.post("", response_model=CustomerResponse, status_code=status.HTTP_201_CREATED)
@router.post(
    "/",
    response_model=CustomerResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
async def create_customer(
    payload: CustomerCreate,
    _admin=Depends(require_admin),
    service: CustomerService = Depends(get_customer_service),
) -> CustomerResponse:
    return await service.create_customer(payload)


@router.patch("/{customer_id}", response_model=CustomerResponse)
async def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    _admin=Depends(require_admin),
    service: CustomerService = Depends(get_customer_service),
) -> CustomerResponse:
    return await service.update_customer(customer_id, payload)


@router.delete("/{customer_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_customer(
    customer_id: int,
    _admin=Depends(require_admin),
    service: CustomerService = Depends(get_customer_service),
) -> Response:
    await service.delete_customer(customer_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
