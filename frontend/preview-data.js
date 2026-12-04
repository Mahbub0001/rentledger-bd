function isoOffset(daysOffset) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function nextFridayIso() {
  const d = new Date();
  const day = d.getDay();
  const diff = (5 - day + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

export function createPreviewState() {
  const friday = nextFridayIso();
  const saturday = (() => {
    const d = new Date(`${friday}T00:00:00`);
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  })();

  const equipment = [
    {
      id: 1,
      name: "RFL Banquet Plastic Chair",
      sku: "CHR-RFL-01",
      category: "Seating",
      total_quantity: 200,
      daily_rate_bdt: 25,
      deposit_per_unit_bdt: 50,
      late_fee_per_day_bdt: 15,
      replacement_cost_bdt: 550,
    },
    {
      id: 2,
      name: "6ft Folding Banquet Table",
      sku: "TBL-BNQ-06",
      category: "Tables",
      total_quantity: 35,
      daily_rate_bdt: 180,
      deposit_per_unit_bdt: 300,
      late_fee_per_day_bdt: 100,
      replacement_cost_bdt: 4200,
    },
    {
      id: 3,
      name: "JBL EON715 Sound System Pair + Mixer",
      sku: "SND-JBL-715",
      category: "Sound",
      total_quantity: 4,
      daily_rate_bdt: 5500,
      deposit_per_unit_bdt: 8000,
      late_fee_per_day_bdt: 2500,
      replacement_cost_bdt: 115000,
    },
    {
      id: 4,
      name: "RGBW Stage LED Par Light 12-Pack",
      sku: "LGT-PAR-12",
      category: "Lighting",
      total_quantity: 6,
      daily_rate_bdt: 2800,
      deposit_per_unit_bdt: 4000,
      late_fee_per_day_bdt: 1200,
      replacement_cost_bdt: 48000,
    },
    {
      id: 5,
      name: "Sony FX3 Cinema Camera Kit",
      sku: "CAM-SNY-FX3",
      category: "Camera",
      total_quantity: 2,
      daily_rate_bdt: 6500,
      deposit_per_unit_bdt: 15000,
      late_fee_per_day_bdt: 3500,
      replacement_cost_bdt: 420000,
    },
    {
      id: 6,
      name: "5kVA Silent Diesel Generator",
      sku: "PWR-GEN-05",
      category: "Power",
      total_quantity: 3,
      daily_rate_bdt: 4500,
      deposit_per_unit_bdt: 7000,
      late_fee_per_day_bdt: 2000,
      replacement_cost_bdt: 145000,
    },
  ];

  const customers = [
    {
      id: 1,
      name: "Tariq Mahmud",
      phone: "01711-458210",
      organization: "Dhaka Wedding Planners",
      address: "Banani Road 11, Dhaka",
      nid_or_ref: "NID-88421094",
    },
    {
      id: 2,
      name: "Nusrat Jahan",
      phone: "01819-904321",
      organization: "Chittagong Cultural Forum",
      address: "Nasirabad, Chattogram",
      nid_or_ref: "NID-73194012",
    },
    {
      id: 3,
      name: "Rafiqul Islam",
      phone: "01912-330415",
      organization: "Dhanmondi Convention Hall",
      address: "Satmasjid Road, Dhaka",
      nid_or_ref: "REF-DCH-19",
    },
  ];

  const bookings = [
    {
      id: 1,
      booking_code: "BK-2026-001",
      customer_id: 1,
      customer_name: "Tariq Mahmud",
      customer_phone: "01711-458210",
      start_date: isoOffset(-4),
      end_date: isoOffset(-2),
      status: "checked_out",
      deposit_paid_bdt: 15000,
      items: [
        { equipment_id: 1, equipment_name: "RFL Banquet Plastic Chair", quantity: 100, unit_daily_rate_bdt: 25, unit_late_fee_bdt: 15 },
        { equipment_id: 2, equipment_name: "6ft Folding Banquet Table", quantity: 15, unit_daily_rate_bdt: 180, unit_late_fee_bdt: 100 },
        { equipment_id: 3, equipment_name: "JBL EON715 Sound System Pair + Mixer", quantity: 1, unit_daily_rate_bdt: 5500, unit_late_fee_bdt: 2500 },
      ],
      settlement: null,
    },
    {
      id: 2,
      booking_code: "BK-2026-002",
      customer_id: 2,
      customer_name: "Nusrat Jahan",
      customer_phone: "01819-904321",
      start_date: friday,
      end_date: saturday,
      status: "confirmed",
      deposit_paid_bdt: 12000,
      items: [
        { equipment_id: 1, equipment_name: "RFL Banquet Plastic Chair", quantity: 120, unit_daily_rate_bdt: 25, unit_late_fee_bdt: 15 },
        { equipment_id: 2, equipment_name: "6ft Folding Banquet Table", quantity: 20, unit_daily_rate_bdt: 180, unit_late_fee_bdt: 100 },
        { equipment_id: 4, equipment_name: "RGBW Stage LED Par Light 12-Pack", quantity: 2, unit_daily_rate_bdt: 2800, unit_late_fee_bdt: 1200 },
      ],
      settlement: null,
    },
    {
      id: 3,
      booking_code: "BK-2026-003",
      customer_id: 3,
      customer_name: "Rafiqul Islam",
      customer_phone: "01912-330415",
      start_date: isoOffset(-10),
      end_date: isoOffset(-9),
      status: "returned",
      deposit_paid_bdt: 10000,
      items: [
        { equipment_id: 6, equipment_name: "5kVA Silent Diesel Generator", quantity: 1, unit_daily_rate_bdt: 4500, unit_late_fee_bdt: 2000 },
      ],
      settlement: {
        actual_return_date: isoOffset(-9),
        late_days: 0,
        rental_charge_bdt: 9000,
        late_fee_bdt: 0,
        damage_charge_bdt: 0,
        deposit_applied_bdt: 10000,
        net_payable_bdt: -1000,
        damage_notes: "Returned clean with full tank.",
      },
    },
  ];

  const knowledgeChunks = [
    {
      id: 1,
      title: "Late Return Grace Period & Daily Fee Policy",
      source_doc: "policies/late_return_rules.md",
      content:
        "Standard return cutoff is 11:00 AM on the day after event end. Up to 2 hours grace is free if notified by phone. Delays of 2 to 6 hours incur 50% of one day late fee; over 6 hours counts as 1 full late day per unit.",
    },
    {
      id: 2,
      title: "Sound & Lighting Damage Rate Card",
      source_doc: "policies/damage_rate_card.md",
      content:
        "Minor cabinet scratch: BDT 0 (normal wear). Blown speaker driver or burnt mixer channel: BDT 4,500 repair charge deducted from security deposit. Broken XLR/power cable: BDT 450 per cable. Cracked plastic banquet chair: BDT 550 replacement.",
    },
    {
      id: 3,
      title: "Outdoor Rain & Security Deposit Settlement",
      source_doc: "policies/deposit_and_weather.md",
      content:
        "Unshielded PA speakers and LED Par fixtures must stay under waterproof canopy during monsoon/rain events. Deposits are refunded immediately at return counter after itemized inspection and late/damage deduction.",
    },
  ];

  return {
    user: { id: 1, full_name: "Karim Uddin (Preview Admin)", email: "owner@rentledger.bd", role: "admin" },
    equipment,
    customers,
    bookings,
    knowledgeChunks,
    nextIds: { equipment: 7, customers: 4, bookings: 4 },
  };
}

export function computeAvailableQty(state, eq, startDate, endDate) {
  if (!startDate || !endDate) {
    const today = isoOffset(0);
    return computeAvailableQty(state, eq, today, today);
  }
  let booked = 0;
  for (const bk of state.bookings) {
    if (bk.status !== "confirmed" && bk.status !== "checked_out") continue;
    if (bk.start_date <= endDate && bk.end_date >= startDate) {
      for (const item of bk.items) {
        if (item.equipment_id === eq.id) {
          booked += Number(item.quantity);
        }
      }
    }
  }
  return Math.max(0, Number(eq.total_quantity) - booked);
}

export function computeSettlementPreview(booking, actualReturnDate, damageChargeBdt) {
  const start = new Date(`${booking.start_date}T00:00:00`);
  const end = new Date(`${booking.end_date}T00:00:00`);
  const ret = new Date(`${(actualReturnDate || booking.end_date)}T00:00:00`);
  const msDay = 86400000;
  const bookedDays = Math.max(1, Math.round((end - start) / msDay) + 1);
  const lateDays = Math.max(0, Math.round((ret - end) / msDay));

  let rentalCharge = 0;
  let dailyLateTotal = 0;
  for (const item of booking.items) {
    rentalCharge += item.quantity * item.unit_daily_rate_bdt * bookedDays;
    dailyLateTotal += item.quantity * item.unit_late_fee_bdt;
  }
  const lateFee = lateDays * dailyLateTotal;
  const damageCharge = Math.max(0, Number(damageChargeBdt || 0));
  const depositPaid = Number(booking.deposit_paid_bdt || 0);
  const netPayable = rentalCharge + lateFee + damageCharge - depositPaid;

  return {
    booked_days: bookedDays,
    late_days: lateDays,
    rental_charge_bdt: rentalCharge,
    late_fee_bdt: lateFee,
    damage_charge_bdt: damageCharge,
    deposit_applied_bdt: depositPaid,
    net_payable_bdt: netPayable,
  };
}

export function simulatePreviewChat(state, userText) {
  const q = userText.toLowerCase();
  const friday = nextFridayIso();

  if (q.includes("chair") || q.includes("চেয়ার") || q.includes("table") || q.includes("টেবিল") || q.includes("available")) {
    const chairs = state.equipment.find((e) => e.category === "Seating") || state.equipment[0];
    const tables = state.equipment.find((e) => e.category === "Tables") || state.equipment[1];
    const lines = [];
    if (chairs) {
      const availChairs = computeAvailableQty(state, chairs, friday, friday);
      lines.push(`• ${chairs.name}: ${availChairs} / ${chairs.total_quantity} available (BDT ${chairs.daily_rate_bdt}/day).`);
    }
    if (tables) {
      const availTables = computeAvailableQty(state, tables, friday, friday);
      lines.push(`• ${tables.name}: ${availTables} / ${tables.total_quantity} available (BDT ${tables.daily_rate_bdt}/day).`);
    }
    return {
      reply: `Preview DB check for Friday (${friday}):\n${lines.join("\n")}\nNote: Booking BK-2026-002 holds 120 chairs and 20 tables for that weekend.`,
      tools_used: ["check_equipment_availability"],
      sources: [],
    };
  }

  if (q.includes("bk-") || q.includes("settlement") || q.includes("হিসাব")) {
    const bk = state.bookings.find((b) => b.booking_code === "BK-2026-001") || state.bookings[0];
    const calc = computeSettlementPreview(bk, isoOffset(0), 0);
    return {
      reply: `Settlement preview for ${bk.booking_code} (${bk.customer_name}) as of today:\n• Rental (${calc.booked_days} days): BDT ${calc.rental_charge_bdt.toLocaleString()}\n• Late fee (${calc.late_days} late days): BDT ${calc.late_fee_bdt.toLocaleString()}\n• Damage: BDT ${calc.damage_charge_bdt.toLocaleString()}\n• Less Deposit Paid: BDT ${calc.deposit_applied_bdt.toLocaleString()}\n• Final Balance: ${calc.net_payable_bdt >= 0 ? `Customer pays BDT ${calc.net_payable_bdt.toLocaleString()}` : `Refund BDT ${Math.abs(calc.net_payable_bdt).toLocaleString()} to customer`}`,
      tools_used: ["calculate_booking_settlement"],
      sources: [],
    };
  }

  if (q.includes("damage") || q.includes("speaker") || q.includes("late") || q.includes("policy") || q.includes("কাটা")) {
    return {
      reply: `From shop policy documents:\n1. Late Return: 2 hours grace with phone notice; 2–6 hours = 50% of 1-day late fee; >6 hours = 1 full late day.\n2. Sound Damage: Blown speaker driver or burnt mixer channel = BDT 4,500 repair charge deducted from deposit; minor scratches = BDT 0.`,
      tools_used: [],
      sources: ["Late Return Grace Period & Daily Fee Policy", "Sound & Lighting Damage Rate Card"],
    };
  }

  return {
    reply: "I checked the RentLedger BD knowledge base, and nothing relevant was found for that item or topic. Please ask about current equipment stock, a booking code settlement, or documented rental/damage policies.",
    tools_used: [],
    sources: [],
  };
}
