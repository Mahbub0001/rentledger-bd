# Security Deposit Settlement & Outdoor Weather Policy

**Shop:** RentLedger BD (Dhaka & Chattogram Operations)

## 1. Security Deposit Collection
- Every rental booking requires an upfront refundable security deposit in **BDT** before equipment leaves the warehouse.
- Standard deposit per unit:
  - RFL Banquet Plastic Chair: **BDT 50 / unit**
  - 6ft Folding Banquet Table: **BDT 300 / unit**
  - RGBW Stage LED Par Light 12-Pack: **BDT 4,000 / pack**
  - 5kVA Silent Diesel Generator: **BDT 7,000 / unit**
  - JBL EON715 Sound System Pair + Mixer: **BDT 8,000 / set**
  - Sony FX3 Cinema Camera Kit: **BDT 15,000 / kit**
- Accepted payment channels: **Cash, bKash, Nagad, or Bank Transfer**.
- Valid customer **NID or organizational reference** (`nid_or_ref`) is verified and recorded at checkout.

## 2. Return Inspection & Deposit Settlement Rules
- Deposits are settled **immediately at the return counter** once staff complete an itemized count and functional test of all returned items.
- **Deterministic Settlement Formula:**
  - `booked_days = max(1, (end_date - start_date).days + 1)`
  - `rental_charge_bdt = booked_days * sum(quantity * unit_daily_rate_bdt)`
  - `late_fee_bdt = late_days * sum(quantity * unit_late_fee_bdt)`
  - `net_payable_bdt = rental_charge_bdt + late_fee_bdt + damage_charge_bdt - deposit_paid_bdt`
- **Refund or Balance Due:**
  - If `net_payable_bdt < 0`, the excess deposit is **refunded immediately** at the counter in cash or via bKash/Nagad.
  - If `net_payable_bdt > 0`, the customer must clear the remaining balance at the return counter before the booking status is finalized as `returned`.

## 3. Outdoor Events, Monsoon & Rain Canopy Requirement
- **Mandatory Rain Canopy:** Unshielded PA speakers, audio mixers, RGBW Stage LED Par fixtures, camera kits, and generator distribution boards **must be kept under a waterproof canopy or pandal** during all outdoor and monsoon/rain events.
- **Ground Elevation:** Electrical speakers, power strips, and amplifiers must be placed on dry stages or pallets at least **6 inches above ground** to prevent water seepage.
- **Liability:** Water or rain damage caused by operating unshielded equipment in open rain without a waterproof canopy voids normal-wear protection. The customer is responsible for all resulting repair charges (e.g., BDT 4,500 per burnt speaker driver/mixer channel) or full replacement costs.
