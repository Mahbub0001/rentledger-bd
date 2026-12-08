import asyncio
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.core.security import hash_password
from app.modules.auth.models import User
from app.modules.bookings.models import Booking, BookingItem, RentalTransaction
from app.modules.bookings.services import BookingService
from app.modules.customers.models import Customer
from app.modules.equipment.models import Equipment


def _next_friday(today: date) -> date:
    diff = (4 - today.weekday()) % 7 or 7
    return today + timedelta(days=diff)


async def seed_database(session: AsyncSession) -> None:
    users_spec = [
        ("Mahbub Ul Alam Bhuiyan", "owner@rentledger.bd", "Admin@123", "admin"),
        ("Sadia Rahman", "staff@rentledger.bd", "Staff@123", "staff"),
    ]
    for full_name, email, password, role in users_spec:
        res = await session.execute(select(User).where(User.email == email))
        existing_user = res.scalar_one_or_none()
        if existing_user is None:
            session.add(
                User(
                    full_name=full_name,
                    email=email,
                    hashed_password=hash_password(password),
                    role=role,
                )
            )
        elif existing_user.full_name != full_name:
            existing_user.full_name = full_name
    await session.flush()

    equipment_spec = [
        {
            "name": "RFL Banquet Plastic Chair",
            "sku": "CHR-RFL-01",
            "category": "Seating",
            "total_quantity": 200,
            "daily_rate_bdt": 25,
            "deposit_per_unit_bdt": 50,
            "late_fee_per_day_bdt": 15,
            "replacement_cost_bdt": 550,
        },
        {
            "name": "6ft Folding Banquet Table",
            "sku": "TBL-BNQ-06",
            "category": "Tables",
            "total_quantity": 35,
            "daily_rate_bdt": 180,
            "deposit_per_unit_bdt": 300,
            "late_fee_per_day_bdt": 100,
            "replacement_cost_bdt": 4200,
        },
        {
            "name": "JBL EON715 Sound System Pair + Mixer",
            "sku": "SND-JBL-715",
            "category": "Sound",
            "total_quantity": 4,
            "daily_rate_bdt": 5500,
            "deposit_per_unit_bdt": 8000,
            "late_fee_per_day_bdt": 2500,
            "replacement_cost_bdt": 115000,
        },
        {
            "name": "RGBW Stage LED Par Light 12-Pack",
            "sku": "LGT-PAR-12",
            "category": "Lighting",
            "total_quantity": 6,
            "daily_rate_bdt": 2800,
            "deposit_per_unit_bdt": 4000,
            "late_fee_per_day_bdt": 1200,
            "replacement_cost_bdt": 48000,
        },
        {
            "name": "Sony FX3 Cinema Camera Kit",
            "sku": "CAM-SNY-FX3",
            "category": "Camera",
            "total_quantity": 2,
            "daily_rate_bdt": 6500,
            "deposit_per_unit_bdt": 15000,
            "late_fee_per_day_bdt": 3500,
            "replacement_cost_bdt": 420000,
        },
        {
            "name": "5kVA Silent Diesel Generator",
            "sku": "PWR-GEN-05",
            "category": "Power",
            "total_quantity": 3,
            "daily_rate_bdt": 4500,
            "deposit_per_unit_bdt": 7000,
            "late_fee_per_day_bdt": 2000,
            "replacement_cost_bdt": 145000,
        },
    ]

    eq_by_sku: dict[str, Equipment] = {}
    for item in equipment_spec:
        res = await session.execute(select(Equipment).where(Equipment.sku == item["sku"]))
        eq = res.scalar_one_or_none()
        if eq is None:
            eq = Equipment(**item)
            session.add(eq)
            await session.flush()
        eq_by_sku[item["sku"]] = eq

    customers_spec = [
        {
            "name": "Tariq Mahmud",
            "phone": "01711-458210",
            "organization": "Dhaka Wedding Planners",
            "address": "Banani Road 11, Dhaka",
            "nid_or_ref": "NID-88421094",
        },
        {
            "name": "Nusrat Jahan",
            "phone": "01819-904321",
            "organization": "Chittagong Cultural Forum",
            "address": "Nasirabad, Chattogram",
            "nid_or_ref": "NID-73194012",
        },
        {
            "name": "Rafiqul Islam",
            "phone": "01912-330415",
            "organization": "Dhanmondi Convention Hall",
            "address": "Satmasjid Road, Dhaka",
            "nid_or_ref": "REF-DCH-19",
        },
    ]

    cust_by_phone: dict[str, Customer] = {}
    for item in customers_spec:
        res = await session.execute(select(Customer).where(Customer.phone == item["phone"]))
        cust = res.scalar_one_or_none()
        if cust is None:
            cust = Customer(**item)
            session.add(cust)
            await session.flush()
        cust_by_phone[item["phone"]] = cust

    today = date.today()
    friday = _next_friday(today)

    bookings_spec = [
        {
            "booking_code": "BK-2026-001",
            "customer_phone": "01711-458210",
            "start_date": today - timedelta(days=4),
            "end_date": today - timedelta(days=2),
            "status": "checked_out",
            "deposit_paid_bdt": 15000,
            "items": [
                ("CHR-RFL-01", 100),
                ("TBL-BNQ-06", 15),
                ("SND-JBL-715", 1),
            ],
            "settlement": None,
        },
        {
            "booking_code": "BK-2026-002",
            "customer_phone": "01819-904321",
            "start_date": friday,
            "end_date": friday + timedelta(days=1),
            "status": "confirmed",
            "deposit_paid_bdt": 12000,
            "items": [
                ("CHR-RFL-01", 120),
                ("TBL-BNQ-06", 20),
                ("LGT-PAR-12", 2),
            ],
            "settlement": None,
        },
        {
            "booking_code": "BK-2026-003",
            "customer_phone": "01912-330415",
            "start_date": today - timedelta(days=10),
            "end_date": today - timedelta(days=9),
            "status": "returned",
            "deposit_paid_bdt": 10000,
            "items": [
                ("PWR-GEN-05", 1),
            ],
            "settlement": {
                "actual_return_date": today - timedelta(days=9),
                "damage_charge_bdt": 0,
                "damage_notes": "Returned clean with full tank.",
            },
        },
    ]

    for spec in bookings_spec:
        res = await session.execute(
            select(Booking).where(Booking.booking_code == spec["booking_code"])
        )
        if res.scalar_one_or_none() is not None:
            continue

        customer = cust_by_phone[spec["customer_phone"]]
        booking_items = []
        for sku, qty in spec["items"]:
            eq = eq_by_sku[sku]
            booking_items.append(
                BookingItem(
                    equipment_id=eq.id,
                    quantity=qty,
                    unit_daily_rate_bdt=eq.daily_rate_bdt,
                    unit_late_fee_bdt=eq.late_fee_per_day_bdt,
                )
            )

        booking = Booking(
            booking_code=spec["booking_code"],
            customer_id=customer.id,
            start_date=spec["start_date"],
            end_date=spec["end_date"],
            status=spec["status"],
            deposit_paid_bdt=spec["deposit_paid_bdt"],
            items=booking_items,
        )
        session.add(booking)
        await session.flush()

        if spec["settlement"] is not None:
            calc = BookingService.compute_settlement(
                booking,
                spec["settlement"]["actual_return_date"],
                damage_charge_bdt=spec["settlement"]["damage_charge_bdt"],
            )
            session.add(
                RentalTransaction(
                    booking_id=booking.id,
                    actual_return_date=calc.actual_return_date,
                    late_days=calc.late_days,
                    rental_charge_bdt=calc.rental_charge_bdt,
                    late_fee_bdt=calc.late_fee_bdt,
                    damage_charge_bdt=calc.damage_charge_bdt,
                    deposit_applied_bdt=calc.deposit_applied_bdt,
                    net_payable_bdt=calc.net_payable_bdt,
                    damage_notes=spec["settlement"]["damage_notes"],
                )
            )

    await session.commit()


async def seed() -> None:
    async with AsyncSessionLocal() as session:
        await seed_database(session)


if __name__ == "__main__":
    asyncio.run(seed())
