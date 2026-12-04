from app.core.exceptions import ConflictError, NotFoundError
from app.modules.customers.models import Customer
from app.modules.customers.repositories import CustomerRepository
from app.modules.customers.schemas import (
    CustomerCreate,
    CustomerResponse,
    CustomerUpdate,
)


def _clean_optional(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


class CustomerService:
    def __init__(self, repo: CustomerRepository) -> None:
        self.repo = repo

    async def list_customers(self, search: str | None = None) -> list[CustomerResponse]:
        customers = await self.repo.list_customers(search=search)
        return [CustomerResponse.model_validate(c) for c in customers]

    async def get_customer(self, customer_id: int) -> CustomerResponse:
        customer = await self.repo.get_by_id(customer_id)
        if customer is None:
            raise NotFoundError(f"Customer {customer_id} not found")
        return CustomerResponse.model_validate(customer)

    async def create_customer(self, payload: CustomerCreate) -> CustomerResponse:
        phone = payload.phone.strip()
        if await self.repo.get_by_phone(phone) is not None:
            raise ConflictError(f"Customer with phone '{phone}' already exists")

        customer = Customer(
            name=payload.name.strip(),
            phone=phone,
            organization=_clean_optional(payload.organization),
            address=_clean_optional(payload.address),
            nid_or_ref=_clean_optional(payload.nid_or_ref),
        )
        created = await self.repo.create(customer)
        return CustomerResponse.model_validate(created)

    async def update_customer(
        self, customer_id: int, payload: CustomerUpdate
    ) -> CustomerResponse:
        customer = await self.repo.get_by_id(customer_id)
        if customer is None:
            raise NotFoundError(f"Customer {customer_id} not found")

        updates = payload.model_dump(exclude_unset=True)
        if "phone" in updates and updates["phone"] is not None:
            new_phone = updates["phone"].strip()
            if new_phone != customer.phone:
                if await self.repo.get_by_phone(new_phone) is not None:
                    raise ConflictError(
                        f"Customer with phone '{new_phone}' already exists"
                    )
            updates["phone"] = new_phone

        if "name" in updates and updates["name"] is not None:
            updates["name"] = updates["name"].strip()

        for opt_field in ("organization", "address", "nid_or_ref"):
            if opt_field in updates:
                updates[opt_field] = _clean_optional(updates[opt_field])

        updated = await self.repo.update(customer, updates)
        return CustomerResponse.model_validate(updated)

    async def delete_customer(self, customer_id: int) -> None:
        customer = await self.repo.get_by_id(customer_id)
        if customer is None:
            raise NotFoundError(f"Customer {customer_id} not found")
        if await self.repo.has_bookings(customer_id):
            raise ConflictError("Cannot delete customer with existing bookings")
        await self.repo.delete(customer)
