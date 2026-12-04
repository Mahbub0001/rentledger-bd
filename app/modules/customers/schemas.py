from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class CustomerBase(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    phone: str = Field(min_length=3, max_length=32)
    organization: str | None = Field(default=None, max_length=200)
    address: str | None = Field(default=None, max_length=300)
    nid_or_ref: str | None = Field(default=None, max_length=100)


class CustomerCreate(CustomerBase):
    pass


class CustomerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    phone: str | None = Field(default=None, min_length=3, max_length=32)
    organization: str | None = Field(default=None, max_length=200)
    address: str | None = Field(default=None, max_length=300)
    nid_or_ref: str | None = Field(default=None, max_length=100)


class CustomerResponse(CustomerBase):
    id: int
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
