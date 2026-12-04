# Late Return Rules & Grace Period Policy

**Shop:** RentLedger BD (Dhaka & Chattogram Operations)

## 1. Standard Return Cutoff
- All rented equipment must be returned to the RentLedger BD warehouse by **11:00 AM** on the day immediately following the booked `end_date` (or on the scheduled return cutoff date).
- Equipment must be accompanied by the original booking code (e.g., `BK-2026-001`) for counter check-in.

## 2. Grace Period & Hourly Late Tiers
- **Up to 2 Hours Grace (11:00 AM – 1:00 PM): BDT 0 (Free)**
  - Free grace period of up to 2 hours is granted **only if the customer notifies the shop by phone** before 11:00 AM.
  - Without prior phone notice, delays past 11:00 AM are billed under the standard late tiers below.
- **2 to 6 Hours Late (1:01 PM – 5:00 PM): 50% of 1 Day's Late Fee**
  - Delays between 2 hours and 6 hours past the 11:00 AM cutoff incur **50% of one day's per-unit late fee** (`0.5 * unit_late_fee_bdt * quantity`).
- **Over 6 Hours Late (After 5:00 PM): 1 Full Late Day**
  - Any return more than 6 hours past the 11:00 AM cutoff counts as **1 full late day** per unit (`unit_late_fee_bdt * quantity`).

## 3. Multi-Day Late Return Calculation
- For returns one or more full calendar days past `end_date`:
  - `late_days = max(0, (actual_return_date - end_date).days)`
  - `late_fee_bdt = late_days * sum(quantity * unit_late_fee_bdt)`
- Reference per-unit daily late fees:
  - RFL Banquet Plastic Chair (`CHR-RFL-01`): **BDT 15 / day**
  - 6ft Folding Banquet Table (`TBL-BNQ-06`): **BDT 100 / day**
  - RGBW Stage LED Par Light 12-Pack (`LGT-PAR-12`): **BDT 1,200 / day**
  - 5kVA Silent Diesel Generator (`PWR-GEN-05`): **BDT 2,000 / day**
  - JBL EON715 Sound System Pair + Mixer (`SND-JBL-715`): **BDT 2,500 / day**
  - Sony FX3 Cinema Camera Kit (`CAM-SNY-FX3`): **BDT 3,500 / day**

## 4. Unnotified Extended Delays
- If equipment is not returned within **48 hours** of the cutoff without an approved extension, the security deposit may be applied immediately toward accrued late fees, and the shop reserves the right to recover items using the customer's verified NID/reference contact.
