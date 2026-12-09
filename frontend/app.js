import { api, ApiError, getDefaultBaseUrl, getToken, setApiBaseUrl, setToken } from "./api.js";
import {
  computeAvailableQty,
  computeSettlementPreview,
  createPreviewState,
  simulatePreviewChat,
} from "./preview-data.js";

const state = {
  previewMode: false,
  previewData: null,
  apiReachable: false,
  user: null,
  activeTab: "dashboard",
  aiOpen: true,
  allEquipment: [],
  allBookings: [],
  equipment: [],
  customers: [],
  bookings: [],
  knowledgeChunks: [],
  chatLoading: false,
  sim: {
    tab: "quote",
    chairs: 100,
    tables: 15,
    sound: 1,
    days: 2,
    late: 1,
    damage: 450,
  },
  chatMessages: [
    {
      role: "assistant",
      content:
        "Hello! Ask me about equipment availability by date, booking return settlements, or rental & damage policies.",
      tools_used: [],
      sources: [],
    },
  ],
};

const el = (id) => document.getElementById(id);

function debounce(fn, delayMs = 200) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatChatMessage(text) {
  const escaped = escapeHtml(text || "");
  const lines = escaped.split(/\r?\n/);
  const parts = [];
  let inList = false;
  let tableRows = [];

  const formatInline = (line) =>
    line
      .replace(/&lt;br\s*\/?&gt;/gi, "<br>")
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, '<code class="mono-num">$1</code>');

  const flushTable = () => {
    if (!tableRows.length) return;
    const isSep = (cells) => cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
    const parsed = tableRows.map((row) =>
      row
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim())
    );
    let html = '<div class="chat-table-wrap"><table class="chat-table">';
    let bodyStart = 0;
    if (parsed.length >= 2 && isSep(parsed[1])) {
      html += `<thead><tr>${parsed[0].map((c) => `<th>${formatInline(c)}</th>`).join("")}</tr></thead>`;
      bodyStart = 2;
    }
    html += "<tbody>";
    for (let i = bodyStart; i < parsed.length; i++) {
      if (isSep(parsed[i])) continue;
      html += `<tr>${parsed[i].map((c) => `<td>${formatInline(c)}</td>`).join("")}</tr>`;
    }
    html += "</tbody></table></div>";
    parts.push(html);
    tableRows = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.includes("|")) {
      if (inList) {
        parts.push("</ul>");
        inList = false;
      }
      tableRows.push(trimmed);
      continue;
    }
    flushTable();

    const bulletMatch = trimmed.match(/^(?:[-•*]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      if (!inList) {
        parts.push("<ul>");
        inList = true;
      }
      parts.push(`<li>${formatInline(bulletMatch[1])}</li>`);
    } else {
      if (inList) {
        parts.push("</ul>");
        inList = false;
      }
      if (trimmed) {
        parts.push(`<p>${formatInline(trimmed)}</p>`);
      }
    }
  }
  flushTable();
  if (inList) parts.push("</ul>");
  return parts.join("") || `<p>${escaped}</p>`;
}

const TOOL_LABELS = {
  check_equipment_availability: "Live Stock Check",
  calculate_booking_settlement: "Settlement Calc",
  list_active_bookings: "Live Bookings",
  search_rental_policies: "Policy Lookup",
};

const SOURCE_LABELS = {
  "late_return_rules.md": "Late Return Policy",
  "damage_rate_card.md": "Damage Rate Card",
  "deposit_and_weather.md": "Deposit & Weather Policy",
  "booking_cancellation_policy.md": "Cancellation Policy",
};

function friendlyToolLabel(name) {
  return TOOL_LABELS[name] || String(name || "").replaceAll("_", " ");
}

function friendlySourceLabel(name) {
  return SOURCE_LABELS[name] || String(name || "").replace(/\.md$/i, "").replaceAll("_", " ");
}

function formatBdt(amount) {
  const num = Number(amount || 0);
  return `৳${num.toLocaleString("en-US")}`;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function isAdmin() {
  return state.user && String(state.user.role || "").toLowerCase() === "admin";
}

function showToast(message, variant = "default") {
  const region = el("toast-region");
  if (!region) return;
  const node = document.createElement("div");
  node.className = `toast ${variant === "ok" ? "toast-ok" : variant === "danger" ? "toast-danger" : ""}`;
  node.textContent = message;
  region.appendChild(node);
  setTimeout(() => {
    node.remove();
  }, 3200);
}

function setBanner(message, type = "warn") {
  const box = state.user || state.previewMode ? el("global-status-banner") : el("landing-status-banner");
  const other = state.user || state.previewMode ? el("landing-status-banner") : el("global-status-banner");
  if (other) {
    other.hidden = true;
    other.textContent = "";
  }
  if (!box) return;
  if (!message) {
    box.hidden = true;
    box.textContent = "";
    return;
  }
  box.className = `alert alert-${type}`;
  box.textContent = message;
  box.hidden = false;
}

function renderHeroSimulator() {
  const s = state.sim;
  el("sim-chairs-val").textContent = String(s.chairs);
  el("sim-tables-val").textContent = String(s.tables);
  el("sim-sound-val").textContent = String(s.sound);
  el("sim-days-val").textContent = String(s.days);
  el("sim-late-val").textContent = String(s.late);

  const dailyRate = s.chairs * 25 + s.tables * 180 + s.sound * 5500;
  const totalRental = dailyRate * s.days;
  const suggestedDeposit = s.chairs * 50 + s.tables * 300 + s.sound * 8000;

  el("sim-quote-output").innerHTML = `
    <div class="ledger-row"><span>Daily equipment rate</span><span class="mono-num">${formatBdt(dailyRate)}</span></div>
    <div class="ledger-row"><span>Estimated rental (${s.days} day${s.days === 1 ? "" : "s"})</span><span class="mono-num">${formatBdt(totalRental)}</span></div>
    <div class="ledger-row total"><span>Suggested security deposit</span><span class="mono-num" style="color:var(--brand);">${formatBdt(suggestedDeposit)}</span></div>
  `;

  const baseRental = 32100;
  const heldDeposit = 15000;
  const lateFee = s.late * 5500;
  const net = baseRental + lateFee + s.damage - heldDeposit;
  const netLabel = net >= 0 ? `Balance Due: ${formatBdt(net)}` : `Refund Customer: ${formatBdt(Math.abs(net))}`;
  const netColor = net > 0 ? "var(--danger)" : "var(--ok)";

  el("sim-settle-output").innerHTML = `
    <div class="ledger-row"><span>3-day rental (100 chairs, 15 tables, JBL)</span><span class="mono-num">${formatBdt(baseRental)}</span></div>
    <div class="ledger-row"><span>Late fee (${s.late} day${s.late === 1 ? "" : "s"})</span><span class="mono-num">${formatBdt(lateFee)}</span></div>
    <div class="ledger-row"><span>Damage charge (Rate Card)</span><span class="mono-num">${formatBdt(s.damage)}</span></div>
    <div class="ledger-row"><span>Less deposit held</span><span class="mono-num">-${formatBdt(heldDeposit)}</span></div>
    <div class="ledger-row total"><span>Final Settlement</span><span class="mono-num" style="color:${netColor};">${netLabel}</span></div>
  `;
}

function updateAiDrawerUi() {
  const workspace = el("app-workspace");
  const drawer = el("chat-drawer");
  const toggleBtn = el("ai-toggle-btn");
  const isActive = Boolean(state.user || state.previewMode);

  toggleBtn.hidden = !isActive;
  toggleBtn.setAttribute("aria-expanded", String(state.aiOpen));
  drawer.hidden = !state.aiOpen;
  workspace.classList.toggle("chat-collapsed", !state.aiOpen);
}

function updateConnectionUi() {
  const dot = el("connection-dot");
  const apiBtn = el("api-config-btn");
  const previewBanner = el("preview-banner");
  const landing = el("landing-view");
  const workspace = el("app-workspace");
  const mainNav = el("main-nav");
  const isActive = Boolean(state.user || state.previewMode);

  landing.hidden = isActive;
  workspace.hidden = !isActive;
  mainNav.hidden = !isActive;
  updateAiDrawerUi();

  if (state.previewMode) {
    dot.className = "badge badge-warn";
    dot.textContent = "Demo Mode";
    apiBtn.hidden = false;
    previewBanner.hidden = false;
    setBanner("");
  } else if (state.apiReachable) {
    dot.className = "badge badge-ok";
    dot.textContent = "Connected";
    apiBtn.hidden = true;
    previewBanner.hidden = true;
  } else {
    dot.className = "badge badge-danger";
    dot.textContent = "Offline";
    apiBtn.hidden = false;
    previewBanner.hidden = true;
  }
}

function renderAuthControls() {
  const container = el("auth-controls");
  container.className = "auth-controls";
  if (!state.user) {
    container.innerHTML = `
      <button type="button" id="open-login-btn" class="btn-primary btn-sm">Sign in</button>
    `;
    el("open-login-btn").addEventListener("click", () => openAuthModal("login"));
  } else {
    const roleClass = isAdmin() ? "badge-teal" : "badge-neutral";
    container.innerHTML = `
      <span class="badge ${roleClass}">${escapeHtml(state.user.role)}</span>
      <span style="font-size:13.5px;font-weight:600;">${escapeHtml(state.user.full_name || state.user.email)}</span>
      <button type="button" id="logout-btn" class="btn-ghost btn-sm">Sign out</button>
    `;
    el("logout-btn").addEventListener("click", handleLogout);
  }

  const writeDisabled = !isAdmin();
  for (const id of ["add-equipment-btn", "add-booking-btn", "add-customer-btn", "dash-new-booking-btn"]) {
    const btn = el(id);
    if (btn) {
      btn.disabled = writeDisabled;
      btn.title = writeDisabled ? "Owner/Admin sign-in required for edits" : "";
    }
  }
}

function renderKpis() {
  const eqSource = state.allEquipment.length ? state.allEquipment : state.equipment;
  const bkSource = state.allBookings.length ? state.allBookings : state.bookings;
  const totalUnits = eqSource.reduce((sum, e) => sum + Number(e.total_quantity || 0), 0);
  const active = bkSource.filter(
    (b) => b.status === "confirmed" || b.status === "checked_out"
  );
  const today = todayIso();
  const overdue = bkSource.filter(
    (b) => b.status === "checked_out" && b.end_date < today
  );
  const deposits = active.reduce((sum, b) => sum + Number(b.deposit_paid_bdt || 0), 0);
  const settledRevenue = bkSource
    .filter((b) => b.status === "returned" && b.settlement)
    .reduce(
      (sum, b) =>
        sum +
        Number(b.settlement.rental_charge_bdt || 0) +
        Number(b.settlement.late_fee_bdt || 0) +
        Number(b.settlement.damage_charge_bdt || 0),
      0
    );

  el("kpi-equipment").textContent = String(eqSource.length);
  el("kpi-equipment-units").textContent = `${totalUnits.toLocaleString("en-US")} total units`;
  el("kpi-active").textContent = String(active.length);
  el("kpi-overdue").textContent = String(overdue.length);
  el("kpi-overdue-card").classList.toggle("kpi-alert", overdue.length > 0);
  el("kpi-deposits").textContent = formatBdt(deposits);
  el("kpi-revenue").textContent = `${formatBdt(settledRevenue)} settled`;
}

function renderDashboard() {
  renderUtilizationChart();
  renderStatusChart();
  renderFinancialChart();
  renderActionQueue();
}

const DEFAULT_CATEGORIES = ["Seating", "Tables", "Sound", "Lighting", "Camera", "Power"];

function getAllCategories() {
  const seen = new Set(DEFAULT_CATEGORIES);
  const src = state.allEquipment.length ? state.allEquipment : state.equipment;
  for (const eq of src) {
    if (eq.category && String(eq.category).trim()) {
      seen.add(String(eq.category).trim());
    }
  }
  return Array.from(seen);
}

function renderEquipmentCategoryPills() {
  const host = el("eq-cat-pills");
  if (!host) return;
  const active = el("eq-category")?.value || "";
  const cats = getAllCategories();
  host.innerHTML = [
    `<button type="button" class="pill-btn eq-cat-pill" data-cat="" aria-pressed="${active === "" ? "true" : "false"}">All</button>`,
    ...cats.map(
      (c) =>
        `<button type="button" class="pill-btn eq-cat-pill" data-cat="${escapeHtml(c)}" aria-pressed="${active === c ? "true" : "false"}">${escapeHtml(c)}</button>`
    ),
  ].join("");
  host.querySelectorAll(".eq-cat-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      setEquipmentCategoryFilter(pill.dataset.cat);
      refreshEquipment().catch((err) => setBanner(err.message, "danger"));
    });
  });
}

function setEquipmentCategoryFilter(category) {
  el("eq-category").value = category;
  document.querySelectorAll(".eq-cat-pill").forEach((pill) => {
    pill.setAttribute("aria-pressed", pill.dataset.cat === category ? "true" : "false");
  });
}

function setBookingStatusFilter(statusVal) {
  el("bk-status").value = statusVal;
  document.querySelectorAll(".bk-status-pill").forEach((pill) => {
    pill.setAttribute("aria-pressed", pill.dataset.status === statusVal ? "true" : "false");
  });
}

function renderUtilizationChart() {
  const host = el("chart-utilization");
  const eqSource = state.allEquipment.length ? state.allEquipment : state.equipment;
  const bkSource = state.allBookings.length ? state.allBookings : state.bookings;
  if (!eqSource.length) {
    host.innerHTML = `<div class="empty-state">Add equipment SKUs to visualize stock utilization.</div>`;
    return;
  }

  const bookedByEq = new Map();
  for (const bk of bkSource) {
    if (bk.status !== "confirmed" && bk.status !== "checked_out") continue;
    for (const item of bk.items || []) {
      bookedByEq.set(item.equipment_id, (bookedByEq.get(item.equipment_id) || 0) + Number(item.quantity || 0));
    }
  }

  const byCat = new Map();
  for (const eq of eqSource) {
    const total = Number(eq.total_quantity || 0);
    const committed = Math.min(total, bookedByEq.get(eq.id) || 0);
    const prev = byCat.get(eq.category) || { category: eq.category, total: 0, committed: 0 };
    prev.total += total;
    prev.committed += committed;
    byCat.set(eq.category, prev);
  }

  const rows = Array.from(byCat.values()).sort((a, b) => {
    const pctA = a.total ? a.committed / a.total : 0;
    const pctB = b.total ? b.committed / b.total : 0;
    return pctB - pctA;
  });

  host.innerHTML = `
    <div class="bar-chart-list" role="img" aria-label="Inventory utilization by category">
      ${rows
        .map((r) => {
          const pct = r.total ? Math.round((r.committed / r.total) * 100) : 0;
          const fillColor = pct >= 80 ? "var(--danger)" : pct >= 40 ? "var(--accent)" : "var(--brand)";
          return `
            <button type="button" class="bar-row-btn dash-cat-jump" data-cat="${escapeHtml(r.category)}">
              <div class="bar-row-top">
                <span class="bar-row-label">${escapeHtml(r.category)}</span>
                <span class="bar-row-meta mono-num">${r.committed}/${r.total} booked (${pct}%)</span>
              </div>
              <div class="bar-track" aria-hidden="true">
                <div class="bar-fill" style="width:${pct}%;background:${fillColor};"></div>
              </div>
            </button>
          `;
        })
        .join("")}
    </div>
  `;

  host.querySelectorAll(".dash-cat-jump").forEach((btn) => {
    btn.addEventListener("click", () => {
      setEquipmentCategoryFilter(btn.dataset.cat);
      switchTab("inventory");
      refreshEquipment().catch((err) => setBanner(err.message, "danger"));
    });
  });
}

function renderStatusChart() {
  const host = el("chart-status");
  const bkSource = state.allBookings.length ? state.allBookings : state.bookings;
  if (!bkSource.length) {
    host.innerHTML = `<div class="empty-state">Create bookings to see status breakdown.</div>`;
    return;
  }

  const today = todayIso();
  const counts = {
    overdue: 0,
    checked_out: 0,
    confirmed: 0,
    returned: 0,
    cancelled: 0,
  };
  for (const b of bkSource) {
    if (b.status === "checked_out" && b.end_date < today) {
      counts.overdue += 1;
    } else if (counts[b.status] !== undefined) {
      counts[b.status] += 1;
    }
  }

  const segments = [
    { key: "overdue", filterStatus: "checked_out", label: "Overdue", count: counts.overdue, color: "#b91c1c" },
    { key: "checked_out", filterStatus: "checked_out", label: "Checked Out", count: counts.checked_out, color: "#d97706" },
    { key: "confirmed", filterStatus: "confirmed", label: "Confirmed", count: counts.confirmed, color: "#0c6b63" },
    { key: "returned", filterStatus: "returned", label: "Returned", count: counts.returned, color: "#15803d" },
    { key: "cancelled", filterStatus: "cancelled", label: "Cancelled", count: counts.cancelled, color: "#94a3b8" },
  ].filter((s) => s.count > 0);

  const total = bkSource.length;
  const r = 48;
  const c = 2 * Math.PI * r;
  let offset = 0;

  const circles = segments
    .map((seg) => {
      const dash = (seg.count / total) * c;
      const svgSeg = `<circle cx="64" cy="64" r="${r}" fill="none" stroke="${seg.color}" stroke-width="18" stroke-dasharray="${dash.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 64 64)" />`;
      offset += dash;
      return svgSeg;
    })
    .join("");

  host.innerHTML = `
    <div class="status-chart-wrap">
      <svg class="donut-svg" width="128" height="128" viewBox="0 0 128 128" role="img" aria-label="Booking status donut chart">
        <circle cx="64" cy="64" r="${r}" fill="none" stroke="var(--surface-subtle)" stroke-width="18" />
        ${circles}
        <text x="64" y="60" text-anchor="middle" font-size="22" font-weight="700" fill="var(--ink)" class="mono-num">${total}</text>
        <text x="64" y="77" text-anchor="middle" font-size="11" fill="var(--ink-muted)">Bookings</text>
      </svg>
      <div class="chart-legend">
        ${segments
          .map(
            (s) => `
            <button type="button" class="legend-item-btn dash-status-jump" data-status="${escapeHtml(s.filterStatus)}">
              <span class="legend-left">
                <span class="legend-swatch" style="background:${s.color};"></span>
                <span>${escapeHtml(s.label)}</span>
              </span>
              <strong class="mono-num">${s.count} (${Math.round((s.count / total) * 100)}%)</strong>
            </button>
          `
          )
          .join("")}
      </div>
    </div>
  `;

  host.querySelectorAll(".dash-status-jump").forEach((btn) => {
    btn.addEventListener("click", () => {
      setBookingStatusFilter(btn.dataset.status);
      switchTab("bookings");
      refreshBookings().catch((err) => setBanner(err.message, "danger"));
    });
  });
}

function renderFinancialChart() {
  const host = el("chart-financials");
  const bkSource = state.allBookings.length ? state.allBookings : state.bookings;
  let heldDeposits = 0;
  let rentalEarned = 0;
  let lateCollected = 0;
  let damageRecovered = 0;

  for (const b of bkSource) {
    if (b.status === "confirmed" || b.status === "checked_out") {
      heldDeposits += Number(b.deposit_paid_bdt || 0);
    }
    if (b.status === "returned" && b.settlement) {
      rentalEarned += Number(b.settlement.rental_charge_bdt || 0);
      lateCollected += Number(b.settlement.late_fee_bdt || 0);
      damageRecovered += Number(b.settlement.damage_charge_bdt || 0);
    }
  }

  const metrics = [
    { label: "Active Held Deposits", value: heldDeposits, color: "#0c6b63" },
    { label: "Rental Revenue (Settled)", value: rentalEarned, color: "#15803d" },
    { label: "Late Fees Collected", value: lateCollected, color: "#d97706" },
    { label: "Damage Recovered", value: damageRecovered, color: "#b91c1c" },
  ];

  const maxVal = Math.max(1, ...metrics.map((m) => m.value));

  host.innerHTML = `
    <div class="bar-chart-list" role="img" aria-label="BDT revenue and deposit chart">
      ${metrics
        .map((m) => {
          const pct = Math.max(m.value > 0 ? 6 : 0, Math.round((m.value / maxVal) * 100));
          return `
            <div class="bar-row">
              <div class="bar-row-top">
                <span class="bar-row-label">${escapeHtml(m.label)}</span>
                <span class="mono-num" style="font-weight:700;">${formatBdt(m.value)}</span>
              </div>
              <div class="bar-track" aria-hidden="true">
                <div class="bar-fill" style="width:${pct}%;background:${m.color};"></div>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderActionQueue() {
  const list = el("action-queue-list");
  const bkSource = state.allBookings.length ? state.allBookings : state.bookings;
  const today = todayIso();
  const items = bkSource
    .filter((b) => b.status === "checked_out" || b.status === "confirmed")
    .sort((a, b) => {
      const aOverdue = a.status === "checked_out" && a.end_date < today ? 0 : 1;
      const bOverdue = b.status === "checked_out" && b.end_date < today ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      return a.end_date.localeCompare(b.end_date);
    })
    .slice(0, 4);

  if (!items.length) {
    list.innerHTML = `<div class="empty-state">All equipment returned and settled.</div>`;
    return;
  }

  list.innerHTML = items
    .map((bk) => {
      const isOverdue = bk.status === "checked_out" && bk.end_date < today;
      const actionBtn =
        bk.status === "confirmed" && isAdmin()
          ? `<button type="button" class="btn-secondary btn-sm q-dispatch-btn" data-id="${bk.id}">Dispatch</button>`
          : isAdmin()
          ? `<button type="button" class="btn-primary btn-sm q-settle-btn" data-id="${bk.id}">Settle</button>`
          : `<button type="button" class="btn-secondary btn-sm q-settle-btn" data-id="${bk.id}">Inspect</button>`;
      return `
        <div class="queue-item ${isOverdue ? "queue-overdue" : ""}">
          <div>
            <div class="queue-title">
              <span class="mono-num">${escapeHtml(bk.booking_code)}</span> · ${escapeHtml(bk.customer_name || "")}
            </div>
            <div class="queue-sub mono-num">
              ${isOverdue ? `Overdue since ${escapeHtml(bk.end_date)}` : `Window: ${escapeHtml(bk.start_date)} to ${escapeHtml(bk.end_date)}`}
            </div>
          </div>
          ${actionBtn}
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".q-dispatch-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleDispatchBooking(Number(btn.dataset.id)));
  });
  list.querySelectorAll(".q-settle-btn").forEach((btn) => {
    btn.addEventListener("click", () => openSettlementModal(Number(btn.dataset.id)));
  });
}

function renderEquipmentTable() {
  const tbody = el("equipment-tbody");
  const badge = el("eq-count-badge");
  if (badge) badge.textContent = `${state.equipment.length}`;
  if (!state.equipment.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No equipment matches your current filter. <button type="button" id="eq-empty-reset" class="btn-secondary btn-sm" style="margin-left:8px;">Reset filters</button></td></tr>`;
    el("eq-empty-reset")?.addEventListener("click", () => el("eq-reset-btn")?.click());
    return;
  }

  const startDate = el("eq-start").value;
  const endDate = el("eq-end").value;

  tbody.innerHTML = state.equipment
    .map((item) => {
      const avail =
        item.available_quantity !== undefined
          ? item.available_quantity
          : state.previewMode
          ? computeAvailableQty(state.previewData, item, startDate, endDate)
          : item.total_quantity;
      const badgeClass =
        avail === 0 ? "badge-danger" : avail < item.total_quantity * 0.25 ? "badge-warn" : "badge-ok";
      const adminActions = isAdmin()
        ? `<div class="action-stack">
             <button type="button" class="btn-primary btn-sm eq-book-btn" data-id="${item.id}" ${avail === 0 ? "disabled" : ""}>Book</button>
             <button type="button" class="btn-secondary btn-sm eq-edit-btn" data-id="${item.id}">Edit</button>
             <button type="button" class="btn-ghost btn-sm eq-del-btn" data-id="${item.id}">Delete</button>
           </div>`
        : `<span class="badge badge-neutral">View only</span>`;

      return `
        <tr>
          <td>
            <div style="font-weight:600;">${escapeHtml(item.name)}</div>
            <div class="mono-num" style="font-size:12px;color:var(--ink-muted);">${escapeHtml(item.sku)}</div>
          </td>
          <td><span class="badge badge-neutral">${escapeHtml(item.category)}</span></td>
          <td class="mono-num">${escapeHtml(item.total_quantity)}</td>
          <td><span class="badge ${badgeClass} mono-num">${escapeHtml(avail)} free</span></td>
          <td class="mono-num">${formatBdt(item.daily_rate_bdt)}</td>
          <td class="mono-num">${formatBdt(item.deposit_per_unit_bdt)}</td>
          <td class="mono-num">${formatBdt(item.late_fee_per_day_bdt)}</td>
          <td>${adminActions}</td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".eq-book-btn").forEach((btn) => {
    btn.addEventListener("click", () => openBookingModal(Number(btn.dataset.id)));
  });

  tbody.querySelectorAll(".eq-edit-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const eq = state.equipment.find((x) => x.id === Number(btn.dataset.id));
      if (eq) openEquipmentModal(eq);
    });
  });

  tbody.querySelectorAll(".eq-del-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleDeleteEquipment(Number(btn.dataset.id)));
  });
}

function bookingStatusBadge(booking) {
  const today = todayIso();
  if (booking.status === "checked_out" && booking.end_date < today) {
    return `<span class="badge badge-danger">Overdue</span>`;
  }
  const map = {
    confirmed: ["badge-teal", "Confirmed"],
    checked_out: ["badge-warn", "Checked out"],
    returned: ["badge-ok", "Returned"],
    cancelled: ["badge-neutral", "Cancelled"],
  };
  const [cls, label] = map[booking.status] || ["badge-neutral", booking.status];
  return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
}

function renderBookingsTable() {
  const tbody = el("bookings-tbody");
  const badge = el("bk-count-badge");
  if (badge) badge.textContent = `${state.bookings.length}`;
  if (!state.bookings.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No bookings match your current filter. <button type="button" id="bk-empty-reset" class="btn-secondary btn-sm" style="margin-left:8px;">Show all</button></td></tr>`;
    el("bk-empty-reset")?.addEventListener("click", () => {
      el("bk-search").value = "";
      setBookingStatusFilter("");
      refreshBookings().catch((err) => setBanner(err.message, "danger"));
    });
    return;
  }

  tbody.innerHTML = state.bookings
    .map((bk) => {
      const itemsText = (bk.items || [])
        .map((i) => `${i.quantity}x ${i.equipment_name || `#${i.equipment_id}`}`)
        .join(", ");
      const canDispatch = isAdmin() && bk.status === "confirmed";
      const canSettle = isAdmin() && (bk.status === "confirmed" || bk.status === "checked_out");
      const canDelete = isAdmin() && bk.status !== "returned";
      const actionHtml = `
        <div class="action-stack">
          ${
            canDispatch
              ? `<button type="button" class="btn-secondary btn-sm bk-dispatch-btn" data-id="${bk.id}">Dispatch</button>`
              : ""
          }
          <button type="button" class="${canSettle ? "btn-primary" : "btn-secondary"} btn-sm bk-view-btn" data-id="${bk.id}">
            ${canSettle ? "Settle" : "Receipt"}
          </button>
          ${
            canDelete
              ? `<button type="button" class="btn-ghost btn-sm bk-del-btn" data-id="${bk.id}">Delete</button>`
              : ""
          }
        </div>
      `;
      return `
        <tr>
          <td class="mono-num nowrap" style="font-weight:600;">${escapeHtml(bk.booking_code)}</td>
          <td>
            <div style="font-weight:600;">${escapeHtml(bk.customer_name || `Customer #${bk.customer_id}`)}</div>
            <div class="mono-num nowrap" style="font-size:12px;color:var(--ink-muted);">${escapeHtml(bk.customer_phone || "")}</div>
          </td>
          <td class="mono-num nowrap">
            <div>${escapeHtml(bk.start_date)}</div>
            <div style="font-size:12px;color:var(--ink-muted);">to ${escapeHtml(bk.end_date)}</div>
          </td>
          <td style="min-width:170px;">${escapeHtml(itemsText || "—")}</td>
          <td class="mono-num nowrap">${formatBdt(bk.deposit_paid_bdt)}</td>
          <td>${bookingStatusBadge(bk)}</td>
          <td>${actionHtml}</td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".bk-dispatch-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleDispatchBooking(Number(btn.dataset.id)));
  });

  tbody.querySelectorAll(".bk-view-btn").forEach((btn) => {
    btn.addEventListener("click", () => openSettlementModal(Number(btn.dataset.id)));
  });

  tbody.querySelectorAll(".bk-del-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleDeleteBooking(Number(btn.dataset.id)));
  });
}

function renderCustomersTable() {
  const tbody = el("customers-tbody");
  const badge = el("cust-count-badge");
  if (badge) badge.textContent = `${state.customers.length}`;
  if (!state.customers.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No customers match your search. <button type="button" id="cust-empty-reset" class="btn-secondary btn-sm" style="margin-left:8px;">Clear search</button></td></tr>`;
    el("cust-empty-reset")?.addEventListener("click", () => {
      el("cust-search").value = "";
      refreshCustomers().catch((err) => setBanner(err.message, "danger"));
    });
    return;
  }

  tbody.innerHTML = state.customers
    .map((c) => {
      const adminActions = isAdmin()
        ? `<div class="action-stack">
             <button type="button" class="btn-secondary btn-sm cust-edit-btn" data-id="${c.id}">Edit</button>
             <button type="button" class="btn-ghost btn-sm cust-del-btn" data-id="${c.id}">Delete</button>
           </div>`
        : `<span class="badge badge-neutral">View only</span>`;
      return `
        <tr>
          <td style="font-weight:600;">${escapeHtml(c.name)}</td>
          <td class="mono-num nowrap">${escapeHtml(c.phone)}</td>
          <td>${escapeHtml(c.organization || "Walk-in")}</td>
          <td>${escapeHtml(c.address || "—")}</td>
          <td class="mono-num nowrap">${escapeHtml(c.nid_or_ref || "—")}</td>
          <td>${adminActions}</td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".cust-edit-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cust = state.customers.find((x) => x.id === Number(btn.dataset.id));
      if (cust) openCustomerModal(cust);
    });
  });

  tbody.querySelectorAll(".cust-del-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleDeleteCustomer(Number(btn.dataset.id)));
  });
}

function formatPolicyBody(rawContent) {
  const lines = String(rawContent || "").split(/\r?\n/);
  const cleaned = lines.filter((line) => {
    const t = line.trim();
    return !(t.startsWith("# ") || t.startsWith("## ") || t.startsWith("### "));
  });
  const text = (cleaned.length ? cleaned : lines)
    .join("\n")
    .replaceAll("`start_date`", "event start date")
    .replaceAll("`end_date`", "event end date")
    .replaceAll("`deposit_paid_bdt`", "security deposit");
  return formatChatMessage(text);
}

function renderKnowledgeChunks() {
  const box = el("knowledge-list");
  const filterText = (el("policy-search")?.value || "").trim().toLowerCase();
  const visible = state.knowledgeChunks.filter(
    (c) =>
      !filterText ||
      (c.title || "").toLowerCase().includes(filterText) ||
      (c.content || "").toLowerCase().includes(filterText) ||
      (c.source_doc || "").toLowerCase().includes(filterText)
  );

  if (!visible.length) {
    const msg = state.knowledgeChunks.length
      ? "No policy clauses match your search."
      : "No policy documents ingested yet.";
    box.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">${msg}</div>`;
    return;
  }
  box.innerHTML = visible
    .map(
      (chunk) => `
      <article class="policy-card">
        <div class="policy-card-head">
          <h3 class="policy-card-title">${escapeHtml(chunk.title || "Shop Policy")}</h3>
          <span class="badge badge-neutral">${escapeHtml(friendlySourceLabel(chunk.source_doc || ""))}</span>
        </div>
        <div class="policy-card-body">${formatPolicyBody(chunk.content)}</div>
      </article>
    `
    )
    .join("");
}

function renderChat() {
  const list = el("chat-messages");
  const bubbles = state.chatMessages
    .map((m) => {
      const bubbleClass = m.role === "user" ? "chat-bubble-user" : "chat-bubble-assistant";
      const toolBadges = (m.tools_used || [])
        .map((t) => `<span class="badge badge-teal">${escapeHtml(friendlyToolLabel(t))}</span>`)
        .join("");
      const sourceBadges = (m.sources || [])
        .map((s) => `<span class="badge badge-neutral">${escapeHtml(friendlySourceLabel(s))}</span>`)
        .join("");
      const meta = toolBadges || sourceBadges ? `<div class="chat-meta">${toolBadges}${sourceBadges}</div>` : "";
      const bodyHtml = m.role === "user" ? `<p>${escapeHtml(m.content)}</p>` : formatChatMessage(m.content);
      return `<div class="chat-bubble ${bubbleClass}">${bodyHtml}${meta}</div>`;
    })
    .join("");

  const thinkingHtml = state.chatLoading
    ? `<div class="chat-bubble chat-bubble-assistant chat-bubble-thinking">Checking inventory &amp; policies...</div>`
    : "";

  list.innerHTML = bubbles + thinkingHtml;
  list.scrollTop = list.scrollHeight;
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.setAttribute("aria-selected", btn.dataset.tab === tabName ? "true" : "false");
  });
  for (const name of ["dashboard", "inventory", "bookings", "customers", "knowledge", "docs"]) {
    el(`tab-${name}`).hidden = name !== tabName;
  }
  if (tabName === "dashboard" && !state.previewMode && state.user) {
    Promise.all([api.listEquipment({}), api.listBookings({})])
      .then(([eqList, bkList]) => {
        state.allEquipment = eqList;
        state.allBookings = bkList;
        renderKpis();
        renderDashboard();
      })
      .catch(() => {});
  }
}

let lastFocusedBeforeModal = null;

function openModal(title, html) {
  lastFocusedBeforeModal = document.activeElement;
  el("modal-title").textContent = title;
  el("modal-body").innerHTML = html;
  el("modal-backdrop").hidden = false;
  const firstInput = el("modal-body").querySelector("input, select, textarea, button");
  if (firstInput) firstInput.focus();
}

function closeModal() {
  el("modal-backdrop").hidden = true;
  el("modal-body").innerHTML = "";
  if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === "function") {
    lastFocusedBeforeModal.focus();
  }
  lastFocusedBeforeModal = null;
}

function openConfirmModal(title, message, confirmLabel, onConfirm) {
  openModal(
    title,
    `
      <p style="margin:0 0 18px;font-size:14.5px;color:var(--ink-muted);">${escapeHtml(message)}</p>
      <div class="modal-footer" style="padding:14px 0 0;margin-top:8px;">
        <button type="button" id="confirm-cancel-btn" class="btn-secondary">Cancel</button>
        <button type="button" id="confirm-ok-btn" class="btn-danger">${escapeHtml(confirmLabel)}</button>
      </div>
    `
  );
  el("confirm-cancel-btn").addEventListener("click", closeModal);
  el("confirm-ok-btn").addEventListener("click", async () => {
    el("confirm-ok-btn").disabled = true;
    await onConfirm();
  });
}

function showModalError(form, message, fieldErrors = {}) {
  let alertBox = form.querySelector("[data-error-summary]");
  if (!alertBox) {
    alertBox = document.createElement("div");
    alertBox.setAttribute("role", "alert");
    alertBox.setAttribute("tabindex", "-1");
    alertBox.dataset.errorSummary = "1";
    alertBox.className = "alert alert-danger";
    form.prepend(alertBox);
  }
  alertBox.textContent = message;
  alertBox.focus();

  form.querySelectorAll("[data-field-error]").forEach((node) => {
    node.textContent = "";
  });
  form.querySelectorAll("[aria-invalid]").forEach((node) => {
    node.removeAttribute("aria-invalid");
  });

  for (const [key, msg] of Object.entries(fieldErrors || {})) {
    const input = form.querySelector(`[name="${key}"]`);
    const errNode = form.querySelector(`[data-field-error="${key}"]`);
    if (input) input.setAttribute("aria-invalid", "true");
    if (errNode) errNode.textContent = msg;
  }
}

function attachBlurValidation(form) {
  form.querySelectorAll("input[required], select[required]").forEach((input) => {
    input.addEventListener("blur", () => {
      const errNode = form.querySelector(`[data-field-error="${input.name}"]`);
      if (!input.value.trim()) {
        input.setAttribute("aria-invalid", "true");
        if (errNode) errNode.textContent = "This field is required.";
      } else {
        input.removeAttribute("aria-invalid");
        if (errNode) errNode.textContent = "";
      }
    });
  });
}

async function performDemoLogin(email, password) {
  try {
    const res = await api.login({ email, password });
    setToken(res.access_token);
    state.previewMode = false;
    state.user = res.user || (await api.me());
    switchTab("dashboard");
    await loadLiveData();
    showToast(`Signed in as ${state.user.full_name || state.user.email}`, "ok");
  } catch (err) {
    setBanner(err.message || "Demo sign-in failed.", "danger");
  }
}

function openAuthModal(mode = "login") {
  const isReg = mode === "register";
  openModal(
    isReg ? "Create Counter Account" : "Sign in to RentLedger BD",
    `
      <div style="display:flex;gap:8px;margin-bottom:14px;">
        <button type="button" id="auth-tab-login" class="${!isReg ? "btn-primary" : "btn-secondary"} btn-sm">Sign in</button>
        <button type="button" id="auth-tab-register" class="${isReg ? "btn-primary" : "btn-secondary"} btn-sm">Register</button>
      </div>
      <form id="auth-form">
        ${
          isReg
            ? `
            <div class="field" style="margin-bottom:12px;">
              <label for="auth-name">Full name</label>
              <input id="auth-name" name="full_name" class="input" required />
              <div class="field-error" data-field-error="full_name"></div>
            </div>
            <div class="field" style="margin-bottom:12px;">
              <label for="auth-role">Role</label>
              <select id="auth-role" name="role" class="select">
                <option value="staff">Staff (Read + AI Assistant)</option>
                <option value="admin">Admin (Owner / Full Counter Writes)</option>
              </select>
            </div>`
            : ""
        }
        <div class="field" style="margin-bottom:12px;">
          <label for="auth-email">Email</label>
          <input id="auth-email" name="email" type="email" class="input" required />
          <div class="field-error" data-field-error="email"></div>
        </div>
        <div class="field" style="margin-bottom:14px;">
          <label for="auth-password">Password</label>
          <div class="password-wrap">
            <input id="auth-password" name="password" type="password" class="input" required minlength="6" />
            <button type="button" id="toggle-password-btn" class="password-toggle-btn" aria-label="Show password" aria-pressed="false">
              Show
            </button>
          </div>
          <div class="field-error" data-field-error="password"></div>
        </div>
        <div class="modal-footer" style="padding:12px 0 0;border-top:0;">
          <button type="submit" class="btn-primary">${isReg ? "Create account" : "Sign in"}</button>
        </div>
      </form>
    `
  );

  el("auth-tab-login").addEventListener("click", () => openAuthModal("login"));
  el("auth-tab-register").addEventListener("click", () => openAuthModal("register"));

  const pwInput = el("auth-password");
  const pwToggle = el("toggle-password-btn");
  pwToggle.addEventListener("click", () => {
    const showing = pwInput.type === "text";
    pwInput.type = showing ? "password" : "text";
    pwToggle.textContent = showing ? "Show" : "Hide";
    pwToggle.setAttribute("aria-pressed", String(!showing));
    pwToggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
  });

  const form = el("auth-form");
  attachBlurValidation(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    try {
      if (isReg) {
        const full_name = String(fd.get("full_name") || "").trim();
        const role = String(fd.get("role") || "staff");
        await api.register({ full_name, email, password, role });
      }
      const res = await api.login({ email, password });
      setToken(res.access_token);
      state.previewMode = false;
      state.user = res.user || (await api.me());
      closeModal();
      switchTab("dashboard");
      await loadLiveData();
      showToast(`Signed in as ${state.user.full_name || state.user.email}`, "ok");
    } catch (err) {
      form.querySelector('[name="password"]').value = "";
      showModalError(form, err.message || "Authentication failed", err.fieldErrors);
    }
  });
}

function openApiConfigModal() {
  openModal(
    "Server Connection",
    `
      <form id="api-config-form">
        <div class="field" style="margin-bottom:12px;">
          <label for="api-url-input">Backend Base URL</label>
          <input id="api-url-input" name="base_url" class="input mono-num" value="${escapeHtml(getDefaultBaseUrl())}" required />
          <span style="font-size:12px;color:var(--ink-muted);">
            Leave as current origin when hosted together, or point to your deployed FastAPI URL.
          </span>
        </div>
        <div class="modal-footer" style="padding:12px 0 0;border-top:0;">
          <button type="submit" class="btn-primary">Save &amp; reconnect</button>
        </div>
      </form>
    `
  );
  el("api-config-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    setApiBaseUrl(el("api-url-input").value);
    state.previewMode = false;
    closeModal();
    await bootstrap();
  });
}

function openEquipmentModal(existing = null) {
  const isEdit = Boolean(existing);
  const categories = getAllCategories();
  openModal(
    isEdit ? `Edit ${existing.name}` : "Add Equipment",
    `
      <form id="equipment-form">
        <div class="grid-2">
          <div class="field">
            <label for="eq-f-name">Item name</label>
            <input id="eq-f-name" name="name" class="input" required value="${escapeHtml(existing?.name || "")}" />
            <div class="field-error" data-field-error="name"></div>
          </div>
          <div class="field">
            <label for="eq-f-sku">SKU code</label>
            <input id="eq-f-sku" name="sku" class="input mono-num" required value="${escapeHtml(existing?.sku || "")}" />
            <div class="field-error" data-field-error="sku"></div>
          </div>
          <div class="field">
            <label for="eq-f-cat">Category</label>
            <select id="eq-f-cat" name="category" class="select">
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHtml(c)}" ${existing?.category === c ? "selected" : ""}>${escapeHtml(c)}</option>`
                )
                .join("")}
              <option value="__custom__">+ Add new category...</option>
            </select>
            <input id="eq-f-cat-custom" name="custom_category" class="input" placeholder="Enter new category (e.g. Stage, Tent)" hidden style="margin-top:6px;" />
            <div class="field-error" data-field-error="custom_category"></div>
          </div>
          <div class="field">
            <label for="eq-f-qty">Total quantity</label>
            <input id="eq-f-qty" name="total_quantity" type="number" min="1" class="input mono-num" required value="${escapeHtml(existing?.total_quantity ?? 1)}" />
            <div class="field-error" data-field-error="total_quantity"></div>
          </div>
          <div class="field">
            <label for="eq-f-rate">Daily rate (BDT)</label>
            <input id="eq-f-rate" name="daily_rate_bdt" type="number" min="0" class="input mono-num" required value="${escapeHtml(existing?.daily_rate_bdt ?? 500)}" />
            <div class="field-error" data-field-error="daily_rate_bdt"></div>
          </div>
          <div class="field">
            <label for="eq-f-dep">Deposit per unit (BDT)</label>
            <input id="eq-f-dep" name="deposit_per_unit_bdt" type="number" min="0" class="input mono-num" required value="${escapeHtml(existing?.deposit_per_unit_bdt ?? 1000)}" />
            <div class="field-error" data-field-error="deposit_per_unit_bdt"></div>
          </div>
          <div class="field">
            <label for="eq-f-late">Late fee/day (BDT)</label>
            <input id="eq-f-late" name="late_fee_per_day_bdt" type="number" min="0" class="input mono-num" required value="${escapeHtml(existing?.late_fee_per_day_bdt ?? 250)}" />
            <div class="field-error" data-field-error="late_fee_per_day_bdt"></div>
          </div>
          <div class="field">
            <label for="eq-f-rep">Replacement cost (BDT)</label>
            <input id="eq-f-rep" name="replacement_cost_bdt" type="number" min="0" class="input mono-num" required value="${escapeHtml(existing?.replacement_cost_bdt ?? 5000)}" />
            <div class="field-error" data-field-error="replacement_cost_bdt"></div>
          </div>
        </div>
        <div class="modal-footer" style="padding:14px 0 0;margin-top:14px;">
          <button type="submit" class="btn-primary">${isEdit ? "Save changes" : "Add equipment"}</button>
        </div>
      </form>
    `
  );

  const form = el("equipment-form");
  const catSelect = el("eq-f-cat");
  const catCustom = el("eq-f-cat-custom");
  catSelect.addEventListener("change", () => {
    const isCustom = catSelect.value === "__custom__";
    catCustom.hidden = !isCustom;
    catCustom.required = isCustom;
    if (isCustom) catCustom.focus();
  });

  attachBlurValidation(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    let selectedCategory = String(fd.get("category") || "").trim();
    if (selectedCategory === "__custom__") {
      selectedCategory = String(fd.get("custom_category") || "").trim();
      if (!selectedCategory) {
        showModalError(form, "Please enter a category name.", { custom_category: "Category name is required." });
        return;
      }
    }
    const payload = {
      name: String(fd.get("name")).trim(),
      sku: String(fd.get("sku")).trim(),
      category: selectedCategory,
      total_quantity: Number(fd.get("total_quantity")),
      daily_rate_bdt: Number(fd.get("daily_rate_bdt")),
      deposit_per_unit_bdt: Number(fd.get("deposit_per_unit_bdt")),
      late_fee_per_day_bdt: Number(fd.get("late_fee_per_day_bdt")),
      replacement_cost_bdt: Number(fd.get("replacement_cost_bdt")),
    };
    try {
      if (state.previewMode) {
        if (isEdit) {
          Object.assign(existing, payload);
        } else {
          state.previewData.equipment.unshift({ id: state.previewData.nextIds.equipment++, ...payload });
        }
        syncFromPreview();
      } else {
        if (isEdit) {
          await api.updateEquipment(existing.id, payload);
        } else {
          await api.createEquipment(payload);
        }
        await refreshEquipment();
        renderDashboard();
      }
      closeModal();
      showToast(isEdit ? "Equipment updated." : "Equipment added.", "ok");
    } catch (err) {
      showModalError(form, err.message, err.fieldErrors);
    }
  });
}

function openCustomerModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(
    isEdit ? `Edit ${existing.name}` : "Add Customer",
    `
      <form id="customer-form">
        <div class="grid-2">
          <div class="field">
            <label for="c-name">Customer name</label>
            <input id="c-name" name="name" class="input" required value="${escapeHtml(existing?.name || "")}" />
            <div class="field-error" data-field-error="name"></div>
          </div>
          <div class="field">
            <label for="c-phone">Phone number</label>
            <input id="c-phone" name="phone" class="input mono-num" required placeholder="017XXXXXXXX" value="${escapeHtml(existing?.phone || "")}" />
            <div class="field-error" data-field-error="phone"></div>
          </div>
          <div class="field">
            <label for="c-org">Organization (optional)</label>
            <input id="c-org" name="organization" class="input" value="${escapeHtml(existing?.organization || "")}" />
          </div>
          <div class="field">
            <label for="c-nid">NID / Ref (optional)</label>
            <input id="c-nid" name="nid_or_ref" class="input mono-num" value="${escapeHtml(existing?.nid_or_ref || "")}" />
          </div>
        </div>
        <div class="field" style="margin-top:12px;">
          <label for="c-addr">Address</label>
          <input id="c-addr" name="address" class="input" value="${escapeHtml(existing?.address || "")}" />
        </div>
        <div class="modal-footer" style="padding:14px 0 0;margin-top:14px;">
          <button type="submit" class="btn-primary">${isEdit ? "Save changes" : "Save customer"}</button>
        </div>
      </form>
    `
  );

  const form = el("customer-form");
  attachBlurValidation(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      name: String(fd.get("name")).trim(),
      phone: String(fd.get("phone")).trim(),
      organization: String(fd.get("organization") || "").trim() || null,
      nid_or_ref: String(fd.get("nid_or_ref") || "").trim() || null,
      address: String(fd.get("address") || "").trim() || null,
    };
    try {
      if (state.previewMode) {
        if (isEdit) {
          Object.assign(existing, payload);
        } else {
          state.previewData.customers.unshift({ id: state.previewData.nextIds.customers++, ...payload });
        }
        syncFromPreview();
      } else {
        if (isEdit) {
          await api.updateCustomer(existing.id, payload);
        } else {
          await api.createCustomer(payload);
        }
        await refreshCustomers();
      }
      closeModal();
      showToast(isEdit ? "Customer updated." : "Customer saved.", "ok");
    } catch (err) {
      showModalError(form, err.message, err.fieldErrors);
    }
  });
}

function openBookingModal(preselectEquipmentId = null) {
  const customerOpts = state.customers
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.phone)})</option>`)
    .join("");
  const eqOpts = state.equipment
    .map((e) => `<option value="${e.id}">${escapeHtml(e.name)} (Max ${e.total_quantity})</option>`)
    .join("");
  const defaultStart = el("eq-start")?.value || todayIso();
  const defaultEnd = el("eq-end")?.value || defaultStart;

  openModal(
    "Create Equipment Booking",
    `
      <form id="booking-form">
        <div class="grid-2">
          <div class="field">
            <label for="bk-cust">Customer</label>
            <select id="bk-cust" name="customer_id" class="select" required>
              ${customerOpts || '<option value="">Add a customer first</option>'}
            </select>
          </div>
          <div class="field">
            <label for="bk-dep">Security deposit paid (BDT)</label>
            <input id="bk-dep" name="deposit_paid_bdt" type="number" min="0" class="input mono-num" value="0" required />
          </div>
          <div class="field">
            <label for="bk-s">Start date</label>
            <input id="bk-s" name="start_date" type="date" class="input" value="${escapeHtml(defaultStart)}" required />
          </div>
          <div class="field">
            <label for="bk-e">End date</label>
            <input id="bk-e" name="end_date" type="date" class="input" value="${escapeHtml(defaultEnd)}" required />
          </div>
        </div>

        <div style="margin-top:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:13px;">Equipment Items</strong>
            <button type="button" id="add-bk-row-btn" class="btn-secondary btn-sm">+ Add item</button>
          </div>
          <div id="bk-items-rows" style="display:flex;flex-direction:column;gap:10px;"></div>
        </div>

        <div id="bk-estimate-box" class="ledger-box" style="margin-top:14px;"></div>

        <div class="modal-footer" style="padding:14px 0 0;margin-top:14px;">
          <button type="submit" class="btn-primary">Confirm booking</button>
        </div>
      </form>
    `
  );

  const rowsWrap = el("bk-items-rows");
  const depInput = el("bk-dep");
  let depositManuallyEdited = false;
  let availabilityByEqId = new Map(state.equipment.map((e) => [e.id, e.total_quantity]));

  depInput.addEventListener("input", () => {
    depositManuallyEdited = true;
  });

  async function refreshWindowAvailability() {
    const startDate = el("bk-s").value;
    const endDate = el("bk-e").value;
    if (!startDate || !endDate || endDate < startDate) return;
    if (state.previewMode) {
      availabilityByEqId = new Map(
        state.previewData.equipment.map((eq) => [
          eq.id,
          computeAvailableQty(state.previewData, eq, startDate, endDate),
        ])
      );
    } else {
      try {
        const list = await api.listEquipment({ start_date: startDate, end_date: endDate });
        availabilityByEqId = new Map(list.map((eq) => [eq.id, eq.available_quantity ?? eq.total_quantity]));
      } catch {
        return;
      }
    }
    updateEstimateAndHints();
  }

  function updateEstimateAndHints() {
    const startVal = el("bk-s").value;
    const endVal = el("bk-e").value;
    const msDay = 86400000;
    const days =
      startVal && endVal && endVal >= startVal
        ? Math.max(1, Math.round((new Date(`${endVal}T00:00:00`) - new Date(`${startVal}T00:00:00`)) / msDay) + 1)
        : 1;

    let estRental = 0;
    let suggestedDeposit = 0;

    rowsWrap.querySelectorAll(".bk-row").forEach((row) => {
      const eqId = Number(row.querySelector(".bk-item-eq").value);
      const qty = Math.max(0, Number(row.querySelector(".bk-item-qty").value || 0));
      const eq = state.equipment.find((x) => x.id === eqId);
      const hintEl = row.querySelector(".bk-row-hint");
      if (eq) {
        const free = availabilityByEqId.get(eqId) ?? eq.total_quantity;
        estRental += qty * eq.daily_rate_bdt * days;
        suggestedDeposit += qty * eq.deposit_per_unit_bdt;
        if (qty > free) {
          hintEl.textContent = `Conflict: only ${free} free for selected dates (requested ${qty}).`;
          hintEl.className = "bk-row-hint hint-danger";
        } else {
          hintEl.textContent = `${free} free for selected dates · ${formatBdt(eq.daily_rate_bdt)}/day · ${formatBdt(eq.deposit_per_unit_bdt)} deposit/unit`;
          hintEl.className = "bk-row-hint";
        }
      }
    });

    if (!depositManuallyEdited) {
      depInput.value = String(suggestedDeposit);
    }

    el("bk-estimate-box").innerHTML = `
      <div class="ledger-row"><span>Duration</span><span class="mono-num">${days} day${days === 1 ? "" : "s"}</span></div>
      <div class="ledger-row"><span>Estimated rental total</span><span class="mono-num">${formatBdt(estRental)}</span></div>
      <div class="ledger-row">
        <span>Suggested security deposit</span>
        <span>
          <strong class="mono-num">${formatBdt(suggestedDeposit)}</strong>
          <button type="button" id="apply-suggested-dep" class="btn-ghost btn-sm" style="min-height:28px;padding:0 8px;margin-left:6px;">Use</button>
        </span>
      </div>
    `;
    el("apply-suggested-dep").addEventListener("click", () => {
      depositManuallyEdited = false;
      depInput.value = String(suggestedDeposit);
    });
  }

  function appendRow(initialEqId = null) {
    const row = document.createElement("div");
    row.className = "bk-row";
    row.innerHTML = `
      <select class="select bk-item-eq">${eqOpts}</select>
      <input type="number" min="1" value="1" class="input mono-num bk-item-qty" aria-label="Quantity" />
      <button type="button" class="btn-ghost btn-sm bk-row-rm" aria-label="Remove item" style="min-height:44px;">×</button>
      <div class="bk-row-hint"></div>
    `;
    if (initialEqId) {
      row.querySelector(".bk-item-eq").value = String(initialEqId);
    }
    row.querySelector(".bk-item-eq").addEventListener("change", updateEstimateAndHints);
    row.querySelector(".bk-item-qty").addEventListener("input", updateEstimateAndHints);
    row.querySelector(".bk-row-rm").addEventListener("click", () => {
      if (rowsWrap.querySelectorAll(".bk-row").length > 1) {
        row.remove();
        updateEstimateAndHints();
      }
    });
    rowsWrap.appendChild(row);
    updateEstimateAndHints();
  }

  appendRow(preselectEquipmentId);
  refreshWindowAvailability();
  el("add-bk-row-btn").addEventListener("click", () => appendRow());
  el("bk-s").addEventListener("change", refreshWindowAvailability);
  el("bk-e").addEventListener("change", refreshWindowAvailability);

  const form = el("booking-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const items = [];
    rowsWrap.querySelectorAll(".bk-row").forEach((r) => {
      const eqId = Number(r.querySelector(".bk-item-eq").value);
      const qty = Number(r.querySelector(".bk-item-qty").value);
      if (eqId && qty > 0) items.push({ equipment_id: eqId, quantity: qty });
    });

    const payload = {
      customer_id: Number(fd.get("customer_id")),
      start_date: String(fd.get("start_date")),
      end_date: String(fd.get("end_date")),
      deposit_paid_bdt: Number(fd.get("deposit_paid_bdt")),
      items,
    };

    if (!payload.customer_id) {
      showModalError(form, "Please add or select a customer first.");
      return;
    }
    if (payload.end_date < payload.start_date) {
      showModalError(form, "End date cannot be earlier than start date.");
      return;
    }
    if (!items.length) {
      showModalError(form, "Add at least one equipment item.");
      return;
    }

    try {
      if (state.previewMode) {
        for (const it of items) {
          const eq = state.previewData.equipment.find((x) => x.id === it.equipment_id);
          const avail = computeAvailableQty(state.previewData, eq, payload.start_date, payload.end_date);
          if (it.quantity > avail) {
            throw new ApiError(409, `Date conflict: only ${avail} of ${eq.name} available for ${payload.start_date} to ${payload.end_date}.`);
          }
        }
        const cust = state.previewData.customers.find((c) => c.id === payload.customer_id);
        const id = state.previewData.nextIds.bookings++;
        state.previewData.bookings.unshift({
          id,
          booking_code: `BK-2026-00${id}`,
          customer_id: payload.customer_id,
          customer_name: cust?.name || "Customer",
          customer_phone: cust?.phone || "",
          start_date: payload.start_date,
          end_date: payload.end_date,
          status: "confirmed",
          deposit_paid_bdt: payload.deposit_paid_bdt,
          items: items.map((it) => {
            const eq = state.previewData.equipment.find((x) => x.id === it.equipment_id);
            return {
              ...it,
              equipment_name: eq.name,
              unit_daily_rate_bdt: eq.daily_rate_bdt,
              unit_late_fee_bdt: eq.late_fee_per_day_bdt,
            };
          }),
          settlement: null,
        });
        syncFromPreview();
      } else {
        await api.createBooking(payload);
        await Promise.all([refreshBookings(), refreshEquipment()]);
        renderDashboard();
      }
      closeModal();
      showToast("Booking confirmed.", "ok");
    } catch (err) {
      showModalError(form, err.message, err.fieldErrors);
    }
  });
}

function buildReceiptText(bk, calc) {
  const balance = calc.net_payable_bdt;
  const line =
    balance >= 0
      ? `Customer Pays Extra: BDT ${balance.toLocaleString("en-US")}`
      : `Refund to Customer: BDT ${Math.abs(balance).toLocaleString("en-US")}`;
  const itemsList = (bk.items || [])
    .map((i) => `- ${i.quantity}x ${i.equipment_name || `#${i.equipment_id}`}`)
    .join("\n");
  return [
    `RentLedger BD — Return Settlement Receipt`,
    `Booking: ${bk.booking_code}`,
    `Customer: ${bk.customer_name} (${bk.customer_phone || ""})`,
    `Booked Window: ${bk.start_date} to ${bk.end_date}`,
    `Actual Return: ${el("st-date")?.value || bk.settlement?.actual_return_date || todayIso()}`,
    ``,
    `Items:`,
    itemsList,
    ``,
    `Rental Charge: BDT ${calc.rental_charge_bdt.toLocaleString("en-US")}`,
    `Late Fee (${calc.late_days} late days): BDT ${calc.late_fee_bdt.toLocaleString("en-US")}`,
    `Damage Charge: BDT ${calc.damage_charge_bdt.toLocaleString("en-US")}`,
    `Less Security Deposit: -BDT ${calc.deposit_applied_bdt.toLocaleString("en-US")}`,
    `${line}`,
  ].join("\n");
}

function openSettlementModal(bookingId) {
  const bk = state.bookings.find((b) => b.id === bookingId);
  if (!bk) return;

  const alreadySettled = bk.status === "returned" && bk.settlement;
  const canSettle = isAdmin() && !alreadySettled && bk.status !== "cancelled";

  openModal(
    `Settlement Ledger — ${bk.booking_code}`,
    `
      <div style="font-size:13px;color:var(--ink-muted);margin-bottom:10px;">
        Customer: <strong>${escapeHtml(bk.customer_name || `#${bk.customer_id}`)}</strong> ·
        Booked: <span class="mono-num">${escapeHtml(bk.start_date)} to ${escapeHtml(bk.end_date)}</span>
      </div>

      <form id="settle-form">
        <div class="grid-2">
          <div class="field">
            <label for="st-date">Actual return date</label>
            <input id="st-date" name="actual_return_date" type="date" class="input"
              value="${escapeHtml(bk.settlement?.actual_return_date || todayIso())}"
              ${canSettle ? "" : "disabled"} />
          </div>
          <div class="field">
            <label for="st-dmg">Damage charge (BDT)</label>
            <input id="st-dmg" name="damage_charge_bdt" type="number" min="0" class="input mono-num"
              value="${escapeHtml(bk.settlement?.damage_charge_bdt ?? 0)}"
              ${canSettle ? "" : "disabled"} />
          </div>
        </div>

        ${
          canSettle
            ? `<div style="margin-top:10px;">
                 <span style="font-size:12px;color:var(--ink-muted);display:block;margin-bottom:6px;">Quick Rate Card Presets:</span>
                 <div class="pill-group">
                   <button type="button" class="pill-btn dmg-preset-btn" data-amt="450" data-note="Broken XLR/power cable (+৳450)">+ Cable (৳450)</button>
                   <button type="button" class="pill-btn dmg-preset-btn" data-amt="550" data-note="Cracked plastic chair (+৳550)">+ Chair (৳550)</button>
                   <button type="button" class="pill-btn dmg-preset-btn" data-amt="4500" data-note="Blown speaker/mixer repair (+৳4,500)">+ Speaker (৳4,500)</button>
                   <button type="button" class="pill-btn dmg-clear-btn">Reset ৳0</button>
                 </div>
               </div>`
            : ""
        }

        <div class="field" style="margin-top:10px;">
          <label for="st-notes">Return condition &amp; damage notes</label>
          <textarea id="st-notes" name="damage_notes" class="textarea" ${canSettle ? "" : "disabled"}>${escapeHtml(bk.settlement?.damage_notes || "")}</textarea>
        </div>

        <div id="settle-ledger-preview" class="ledger-box"></div>

        <div class="modal-footer" style="padding:14px 0 0;margin-top:14px;">
          <button type="button" id="copy-receipt-btn" class="btn-secondary btn-sm">Copy Receipt</button>
          <button type="button" id="print-receipt-btn" class="btn-secondary btn-sm">Print</button>
          ${
            canSettle
              ? `<button type="submit" class="btn-primary">Confirm return &amp; settle</button>`
              : ""
          }
        </div>
      </form>
    `
  );

  let latestCalc = null;

  function renderBreakdown() {
    latestCalc =
      bk.settlement && bk.status === "returned"
        ? bk.settlement
        : computeSettlementPreview(bk, el("st-date").value, el("st-dmg").value);
    const balance = latestCalc.net_payable_bdt;
    const balanceText =
      balance >= 0
        ? `Customer pays extra: ${formatBdt(balance)}`
        : `Refund to customer: ${formatBdt(Math.abs(balance))}`;
    const balanceColor = balance > 0 ? "var(--danger)" : "var(--ok)";

    el("settle-ledger-preview").innerHTML = `
      <div class="ledger-row"><span>Rental charge</span><span class="mono-num">${formatBdt(latestCalc.rental_charge_bdt)}</span></div>
      <div class="ledger-row"><span>Late fee (${latestCalc.late_days} late days)</span><span class="mono-num">${formatBdt(latestCalc.late_fee_bdt)}</span></div>
      <div class="ledger-row"><span>Damage charge</span><span class="mono-num">${formatBdt(latestCalc.damage_charge_bdt)}</span></div>
      <div class="ledger-row"><span>Less security deposit paid</span><span class="mono-num">-${formatBdt(latestCalc.deposit_applied_bdt)}</span></div>
      <div class="ledger-row total"><span>Final Settlement</span><span class="mono-num" style="color:${balanceColor};">${balanceText}</span></div>
    `;
  }

  renderBreakdown();
  el("copy-receipt-btn").addEventListener("click", async () => {
    if (!latestCalc) return;
    try {
      await navigator.clipboard.writeText(buildReceiptText(bk, latestCalc));
      showToast("Receipt copied to clipboard.", "ok");
    } catch {
      showToast("Could not access clipboard.", "danger");
    }
  });
  el("print-receipt-btn").addEventListener("click", () => window.print());

  if (canSettle) {
    el("st-date").addEventListener("input", renderBreakdown);
    el("st-dmg").addEventListener("input", renderBreakdown);
    document.querySelectorAll(".dmg-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cur = Number(el("st-dmg").value || 0);
        el("st-dmg").value = String(cur + Number(btn.dataset.amt));
        const existingNotes = el("st-notes").value.trim();
        el("st-notes").value = existingNotes ? `${existingNotes}; ${btn.dataset.note}` : btn.dataset.note;
        renderBreakdown();
      });
    });
    const clearBtn = document.querySelector(".dmg-clear-btn");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        el("st-dmg").value = "0";
        el("st-notes").value = "";
        renderBreakdown();
      });
    }

    const form = el("settle-form");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        actual_return_date: el("st-date").value,
        damage_charge_bdt: Number(el("st-dmg").value || 0),
        damage_notes: el("st-notes").value.trim(),
      };
      try {
        if (state.previewMode) {
          const calc = computeSettlementPreview(bk, payload.actual_return_date, payload.damage_charge_bdt);
          bk.status = "returned";
          bk.settlement = { ...calc, ...payload };
          syncFromPreview();
        } else {
          await api.settleBooking(bk.id, payload);
          await Promise.all([refreshBookings(), refreshEquipment()]);
          renderDashboard();
        }
        closeModal();
        showToast(`${bk.booking_code} settled and marked returned.`, "ok");
      } catch (err) {
        showModalError(form, err.message, err.fieldErrors);
      }
    });
  }
}

async function handleDispatchBooking(id) {
  const bk = state.bookings.find((b) => b.id === id);
  if (!bk) return;
  try {
    if (state.previewMode) {
      bk.status = "checked_out";
      syncFromPreview();
    } else {
      await api.updateBooking(id, { status: "checked_out" });
      await Promise.all([refreshBookings(), refreshEquipment()]);
      renderDashboard();
    }
    showToast(`${bk.booking_code} marked checked out.`, "ok");
  } catch (err) {
    setBanner(err.message, "danger");
  }
}

function handleDeleteEquipment(id) {
  const eq = state.equipment.find((x) => x.id === id);
  openConfirmModal(
    "Delete Equipment",
    `Remove "${eq?.name || "this item"}" from inventory?`,
    "Delete equipment",
    async () => {
      try {
        if (state.previewMode) {
          state.previewData.equipment = state.previewData.equipment.filter((e) => e.id !== id);
          syncFromPreview();
        } else {
          await api.deleteEquipment(id);
          await refreshEquipment();
          renderDashboard();
        }
        closeModal();
        showToast("Equipment deleted.");
      } catch (err) {
        closeModal();
        setBanner(err.message, "danger");
      }
    }
  );
}

function handleDeleteCustomer(id) {
  const cust = state.customers.find((c) => c.id === id);
  openConfirmModal(
    "Delete Customer",
    `Remove "${cust?.name || "this customer"}" from records?`,
    "Delete customer",
    async () => {
      try {
        if (state.previewMode) {
          state.previewData.customers = state.previewData.customers.filter((c) => c.id !== id);
          syncFromPreview();
        } else {
          await api.deleteCustomer(id);
          await refreshCustomers();
        }
        closeModal();
        showToast("Customer deleted.");
      } catch (err) {
        closeModal();
        setBanner(err.message, "danger");
      }
    }
  );
}

function handleDeleteBooking(id) {
  const bk = state.bookings.find((b) => b.id === id);
  openConfirmModal(
    "Delete Booking",
    `Delete booking ${bk?.booking_code || `#${id}`}? Reserved stock will be released.`,
    "Delete booking",
    async () => {
      try {
        if (state.previewMode) {
          state.previewData.bookings = state.previewData.bookings.filter((b) => b.id !== id);
          syncFromPreview();
        } else {
          await api.deleteBooking(id);
          await Promise.all([refreshBookings(), refreshEquipment()]);
          renderDashboard();
        }
        closeModal();
        showToast("Booking deleted.");
      } catch (err) {
        closeModal();
        setBanner(err.message, "danger");
      }
    }
  );
}

function handleLogout() {
  setToken("");
  state.user = null;
  state.equipment = [];
  state.customers = [];
  state.bookings = [];
  state.knowledgeChunks = [];
  if (state.previewMode) {
    state.previewMode = false;
  }
  renderAll();
  showToast("Signed out.");
}

function syncFromPreview() {
  const p = state.previewData;
  state.user = p.user;
  const eqSearch = el("eq-search").value.trim().toLowerCase();
  const eqCat = el("eq-category").value;
  state.equipment = p.equipment.filter((e) => {
    const matchText = !eqSearch || e.name.toLowerCase().includes(eqSearch) || e.sku.toLowerCase().includes(eqSearch);
    const matchCat = !eqCat || e.category === eqCat;
    return matchText && matchCat;
  });

  const custSearch = el("cust-search").value.trim().toLowerCase();
  state.customers = p.customers.filter(
    (c) =>
      !custSearch ||
      c.name.toLowerCase().includes(custSearch) ||
      c.phone.toLowerCase().includes(custSearch) ||
      (c.organization || "").toLowerCase().includes(custSearch)
  );

  const bkSearch = el("bk-search").value.trim().toLowerCase();
  const bkStatus = el("bk-status").value;
  state.bookings = p.bookings.filter((b) => {
    const matchText =
      !bkSearch ||
      b.booking_code.toLowerCase().includes(bkSearch) ||
      (b.customer_name || "").toLowerCase().includes(bkSearch);
    const matchStatus = !bkStatus || b.status === bkStatus;
    return matchText && matchStatus;
  });

  state.knowledgeChunks = p.knowledgeChunks;
  renderAll();
}

async function refreshEquipment() {
  if (state.previewMode) return syncFromPreview();
  const search = el("eq-search").value.trim();
  const category = el("eq-category").value;
  const start_date = el("eq-start").value;
  const end_date = el("eq-end").value;
  state.equipment = await api.listEquipment({ search, category, start_date, end_date });
  if (!search && !category && !start_date && !end_date) {
    state.allEquipment = state.equipment;
  }
  renderKpis();
  renderEquipmentCategoryPills();
  renderEquipmentTable();
}

async function refreshCustomers() {
  if (state.previewMode) return syncFromPreview();
  state.customers = await api.listCustomers({ search: el("cust-search").value });
  renderCustomersTable();
}

async function refreshBookings() {
  if (state.previewMode) return syncFromPreview();
  const search = el("bk-search").value.trim();
  const status = el("bk-status").value;
  state.bookings = await api.listBookings({ search, status });
  if (!search && !status) {
    state.allBookings = state.bookings;
  }
  renderKpis();
  renderBookingsTable();
}

async function refreshKnowledge() {
  if (state.previewMode) return syncFromPreview();
  try {
    state.knowledgeChunks = await api.listKnowledgeChunks();
    renderKnowledgeChunks();
  } catch (err) {
    setBanner(err.message, "warn");
  }
}

async function loadLiveData() {
  setBanner("");
  try {
    await Promise.all([refreshEquipment(), refreshCustomers(), refreshBookings(), refreshKnowledge()]);
  } catch (err) {
    if (err.status === 401) {
      setBanner("");
    } else {
      setBanner(err.message, "warn");
    }
  }
  renderAll();
}

function renderAll() {
  renderHeroSimulator();
  updateConnectionUi();
  renderAuthControls();
  renderKpis();
  renderDashboard();
  renderEquipmentCategoryPills();
  renderEquipmentTable();
  renderBookingsTable();
  renderCustomersTable();
  renderKnowledgeChunks();
  renderChat();
}

function enablePreviewMode() {
  state.previewMode = true;
  if (!state.previewData) {
    state.previewData = createPreviewState();
  }
  switchTab("dashboard");
  setBanner("");
  syncFromPreview();
}

async function handleChatSubmit(text) {
  const prompt = text.trim();
  if (!prompt || state.chatLoading) return;
  if (!state.aiOpen) {
    state.aiOpen = true;
    updateAiDrawerUi();
  }
  state.chatMessages.push({ role: "user", content: prompt });
  state.chatLoading = true;
  renderChat();
  el("chat-input").value = "";
  el("chat-send-btn").disabled = true;

  try {
    let replyData;
    if (state.previewMode) {
      replyData = simulatePreviewChat(state.previewData, prompt);
    } else {
      const payloadMsgs = state.chatMessages.map(({ role, content }) => ({ role, content }));
      replyData = await api.chat(payloadMsgs);
    }
    state.chatMessages.push({
      role: "assistant",
      content: replyData.reply || replyData.answer || "",
      tools_used: replyData.tools_used || [],
      sources: replyData.sources || [],
    });
  } catch (err) {
    state.chatMessages.push({
      role: "assistant",
      content: `Request failed (${err.status || "network"}): ${err.message}`,
      tools_used: [],
      sources: [],
    });
  } finally {
    state.chatLoading = false;
    el("chat-send-btn").disabled = false;
    renderChat();
  }
}

async function handleMcpProbe(method, rawParams = "") {
  const out = el("mcp-output");
  let parsedParams = {};
  if (rawParams) {
    try {
      parsedParams = JSON.parse(rawParams);
    } catch {
      parsedParams = {};
    }
  }
  if (state.previewMode) {
    const sample = {
      "tools/list": {
        tools: [
          { name: "check_equipment_availability", description: "Check remaining stock across dates" },
          { name: "calculate_booking_settlement", description: "Compute rental + late + damage - deposit" },
          { name: "search_rental_policies", description: "Semantic search over shop policies" },
        ],
      },
      "resources/list": {
        resources: [{ uri: "rentledger://policies/summary", name: "Shop Policies & Damage Rate Card" }],
      },
      "prompts/list": {
        prompts: [{ name: "settlement_dispute_helper", description: "Draft itemized return breakdown" }],
      },
      "tools/call": {
        content: [{ type: "text", text: '{"booking_code":"BK-2026-001","net_payable_bdt":28100}' }],
      },
    };
    out.textContent = JSON.stringify(sample[method] || {}, null, 2);
    return;
  }
  out.textContent = `Querying POST /mcp (${method})...`;
  try {
    const res = await api.probeMcp(method, parsedParams);
    out.textContent = JSON.stringify(res, null, 2);
  } catch (err) {
    out.textContent = `Error (${err.status}): ${err.message}`;
  }
}

async function bootstrap() {
  state.apiReachable = false;
  if (getToken()) {
    try {
      const me = await api.me();
      if (state.previewMode) return;
      state.user = me;
      state.apiReachable = true;
      switchTab("dashboard");
      await loadLiveData();
      return;
    } catch (err) {
      if (state.previewMode) return;
      if (err.status === 401) {
        setToken("");
        state.user = null;
        state.apiReachable = true;
      }
    }
  } else {
    try {
      await api.checkHealth();
      if (state.previewMode) return;
      state.apiReachable = true;
    } catch {
      if (state.previewMode) return;
      state.apiReachable = false;
    }
  }

  if (state.previewMode) return;
  if (!state.apiReachable) {
    setBanner(
      `Cannot reach server at ${getDefaultBaseUrl()}. Click "Explore Demo" or check connection settings.`,
      "warn"
    );
  } else {
    setBanner("");
  }
  renderAll();
}

function wireEvents() {
  el("brand-home-btn").addEventListener("click", () => {
    if (state.user || state.previewMode) {
      switchTab("dashboard");
    }
  });

  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  document.querySelectorAll(".dash-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.target));
  });

  // Hero Simulator interactions
  document.querySelectorAll(".sim-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.sim.tab = btn.dataset.sim;
      document.querySelectorAll(".sim-tab").forEach((t) => {
        t.setAttribute("aria-selected", t.dataset.sim === state.sim.tab ? "true" : "false");
      });
      el("sim-panel-quote").hidden = state.sim.tab !== "quote";
      el("sim-panel-settle").hidden = state.sim.tab !== "settle";
    });
  });

  document.querySelectorAll(".stepper-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.step;
      const delta = Number(btn.dataset.delta);
      const limits = {
        chairs: [0, 200],
        tables: [0, 35],
        sound: [0, 4],
        days: [1, 7],
        late: [0, 5],
      };
      const [min, max] = limits[key];
      state.sim[key] = Math.min(max, Math.max(min, state.sim[key] + delta));
      renderHeroSimulator();
    });
  });

  document.querySelectorAll(".sim-dmg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.sim.damage = Number(btn.dataset.dmg);
      document.querySelectorAll(".sim-dmg-btn").forEach((b) => {
        b.setAttribute("aria-pressed", b === btn ? "true" : "false");
      });
      renderHeroSimulator();
    });
  });

  // AI Drawer toggle
  el("ai-toggle-btn").addEventListener("click", () => {
    state.aiOpen = !state.aiOpen;
    updateAiDrawerUi();
  });
  el("close-chat-btn").addEventListener("click", () => {
    state.aiOpen = false;
    updateAiDrawerUi();
  });

  el("api-config-btn").addEventListener("click", openApiConfigModal);
  el("exit-preview-btn").addEventListener("click", () => {
    state.previewMode = false;
    state.user = null;
    bootstrap();
  });

  el("hero-demo-admin-btn").addEventListener("click", () => {
    if (state.apiReachable) {
      performDemoLogin("mahbub@gmail.com", "mahbub123");
    } else {
      enablePreviewMode();
    }
  });
  el("hero-demo-staff-btn").addEventListener("click", () => {
    if (state.apiReachable) {
      performDemoLogin("staff@rentledger.bd", "Staff@123");
    } else {
      enablePreviewMode();
    }
  });
  el("hero-login-btn").addEventListener("click", () => openAuthModal("login"));

  el("modal-close-btn").addEventListener("click", closeModal);
  el("modal-backdrop").addEventListener("click", (e) => {
    if (e.target === el("modal-backdrop")) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    const backdrop = el("modal-backdrop");
    if (!backdrop.hidden) {
      if (e.key === "Escape") {
        closeModal();
        return;
      }
      if (e.key === "Tab") {
        const focusables = Array.from(
          backdrop.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
        ).filter((node) => !node.hidden && node.offsetParent !== null);
        if (focusables.length) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    }
  });

  document.querySelectorAll('[role="tablist"]').forEach((tablist) => {
    tablist.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
      const idx = tabs.indexOf(document.activeElement);
      if (idx === -1) return;
      e.preventDefault();
      const next = e.key === "ArrowRight" ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
      tabs[next].focus();
      tabs[next].click();
    });
  });

  // Live filters & pills
  document.querySelectorAll(".eq-cat-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      setEquipmentCategoryFilter(pill.dataset.cat);
      refreshEquipment().catch((err) => setBanner(err.message, "danger"));
    });
  });
  el("eq-search").addEventListener(
    "input",
    debounce(() => refreshEquipment().catch((err) => setBanner(err.message, "danger")), 200)
  );
  el("eq-start").addEventListener("change", () => refreshEquipment().catch((err) => setBanner(err.message, "danger")));
  el("eq-end").addEventListener("change", () => refreshEquipment().catch((err) => setBanner(err.message, "danger")));
  el("equipment-filter-form").addEventListener("submit", (e) => {
    e.preventDefault();
    refreshEquipment().catch((err) => setBanner(err.message, "danger"));
  });
  el("eq-reset-btn").addEventListener("click", () => {
    el("eq-search").value = "";
    setEquipmentCategoryFilter("");
    el("eq-start").value = "";
    el("eq-end").value = "";
    refreshEquipment().catch((err) => setBanner(err.message, "danger"));
  });

  document.querySelectorAll(".bk-status-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      setBookingStatusFilter(pill.dataset.status);
      refreshBookings().catch((err) => setBanner(err.message, "danger"));
    });
  });
  el("bk-search").addEventListener(
    "input",
    debounce(() => refreshBookings().catch((err) => setBanner(err.message, "danger")), 200)
  );
  el("booking-filter-form").addEventListener("submit", (e) => {
    e.preventDefault();
    refreshBookings().catch((err) => setBanner(err.message, "danger"));
  });

  el("cust-search").addEventListener(
    "input",
    debounce(() => refreshCustomers().catch((err) => setBanner(err.message, "danger")), 200)
  );
  el("customer-filter-form").addEventListener("submit", (e) => {
    e.preventDefault();
    refreshCustomers().catch((err) => setBanner(err.message, "danger"));
  });

  el("policy-search").addEventListener("input", () => renderKnowledgeChunks());

  el("add-equipment-btn").addEventListener("click", () => openEquipmentModal());
  el("add-customer-btn").addEventListener("click", () => openCustomerModal());
  el("add-booking-btn").addEventListener("click", () => openBookingModal());
  el("dash-new-booking-btn").addEventListener("click", () => openBookingModal());
  el("refresh-knowledge-btn").addEventListener("click", refreshKnowledge);

  document.querySelectorAll(".mcp-probe-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleMcpProbe(btn.dataset.method, btn.dataset.params || ""));
  });

  document.querySelectorAll(".copy-snippet-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy || "");
        showToast("Copied to clipboard.", "ok");
      } catch {
        showToast("Could not access clipboard.", "danger");
      }
    });
  });

  el("copy-mcp-out-btn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(el("mcp-output").textContent || "");
      showToast("MCP output copied.", "ok");
    } catch {
      showToast("Could not access clipboard.", "danger");
    }
  });

  el("chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    handleChatSubmit(el("chat-input").value);
  });
  document.querySelectorAll(".chat-suggestion").forEach((chip) => {
    chip.addEventListener("click", () => handleChatSubmit(chip.dataset.prompt));
  });
  el("clear-chat-btn").addEventListener("click", () => {
    state.chatMessages = [state.chatMessages[0]];
    renderChat();
  });
}

wireEvents();
bootstrap();
