from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class EquipmentBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    sku: str = Field(min_length=1, max_length=64)
    category: str = Field(min_length=1, max_length=64)
    total_quantity: int = Field(ge=1)
    daily_rate_bdt: int = Field(ge=0)
    deposit_per_unit_bdt: int = Field(ge=0)
    late_fee_per_day_bdt: int = Field(ge=0)
    replacement_cost_bdt: int = Field(ge=0)


class EquipmentCreate(EquipmentBase):
    pass


class EquipmentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    sku: str | None = Field(default=None, min_length=1, max_length=64)
    category: str | None = Field(default=None, min_length=1, max_length=64)
    total_quantity: int | None = Field(default=None, ge=1)
    daily_rate_bdt: int | None = Field(default=None, ge=0)
    deposit_per_unit_bdt: int | None = Field(default=None, ge=0)
    late_fee_per_day_bdt: int | None = Field(default=None, ge=0)
    replacement_cost_bdt: int | None = Field(default=None, ge=0)


class EquipmentResponse(EquipmentBase):
    id: int
    available_quantity: int | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
