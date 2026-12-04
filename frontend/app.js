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
  activeTab: "inventory",
  equipment: [],
  customers: [],
  bookings: [],
  knowledgeChunks: [],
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

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

function setBanner(message, type = "warn") {
  const box = el("global-status-banner");
  if (!message) {
    box.hidden = true;
    box.textContent = "";
    return;
  }
  box.className = `alert alert-${type}`;
  box.textContent = message;
  box.hidden = false;
}

function updateConnectionUi() {
  const dot = el("connection-dot");
  const previewBtn = el("preview-toggle-btn");
  const previewBanner = el("preview-banner");

  if (state.previewMode) {
    dot.className = "badge badge-warn";
    dot.textContent = "Preview";
    previewBtn.hidden = true;
    previewBanner.hidden = false;
    setBanner("");
  } else if (state.apiReachable) {
    dot.className = "badge badge-ok";
    dot.textContent = "API: Online";
    previewBtn.hidden = false;
    previewBtn.textContent = "Preview Sample Data";
    previewBanner.hidden = true;
  } else {
    dot.className = "badge badge-danger";
    dot.textContent = "API: Offline";
    previewBtn.hidden = false;
    previewBtn.textContent = "Preview Sample Data";
    previewBanner.hidden = true;
  }
}

function renderAuthControls() {
  const container = el("auth-controls");
  if (!state.user) {
    container.innerHTML = `
      <button type="button" id="open-login-btn" class="btn-primary btn-sm">Sign in</button>
    `;
    el("open-login-btn").addEventListener("click", () => openAuthModal("login"));
  } else {
    const roleClass = isAdmin() ? "badge-teal" : "badge-neutral";
    container.innerHTML = `
      <span class="badge ${roleClass}">${escapeHtml(state.user.role)}</span>
      <span style="font-size:13px;font-weight:600;">${escapeHtml(state.user.full_name || state.user.email)}</span>
      <button type="button" id="logout-btn" class="btn-ghost btn-sm">Sign out</button>
    `;
    el("logout-btn").addEventListener("click", handleLogout);
  }

  const writeDisabled = !isAdmin();
  for (const id of ["add-equipment-btn", "add-booking-btn", "add-customer-btn"]) {
    const btn = el(id);
    if (btn) {
      btn.disabled = writeDisabled;
      btn.title = writeDisabled ? "Admin login required for writes" : "";
    }
  }
}

function renderKpis() {
  el("kpi-equipment").textContent = String(state.equipment.length);
  const active = state.bookings.filter(
    (b) => b.status === "confirmed" || b.status === "checked_out"
  );
  const today = todayIso();
  const overdue = state.bookings.filter(
    (b) => b.status === "checked_out" && b.end_date < today
  );
  const deposits = active.reduce((sum, b) => sum + Number(b.deposit_paid_bdt || 0), 0);

  el("kpi-active").textContent = String(active.length);
  el("kpi-overdue").textContent = String(overdue.length);
  el("kpi-deposits").textContent = formatBdt(deposits);
}

function renderEquipmentTable() {
  const tbody = el("equipment-tbody");
  if (!state.equipment.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">No equipment found.</td></tr>`;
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
             <button type="button" class="btn-secondary btn-sm eq-edit-btn" data-id="${item.id}">Edit</button>
             <button type="button" class="btn-ghost btn-sm eq-del-btn" data-id="${item.id}">Delete</button>
           </div>`
        : `<span class="badge badge-neutral">Read only</span>`;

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
  if (!state.bookings.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No bookings found.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.bookings
    .map((bk) => {
      const itemsText = (bk.items || [])
        .map((i) => `${i.quantity}x ${i.equipment_name || `#${i.equipment_id}`}`)
        .join(", ");
      const canSettle = isAdmin() && (bk.status === "confirmed" || bk.status === "checked_out");
      const actionHtml = `
        <div class="action-stack">
          <button type="button" class="btn-secondary btn-sm bk-view-btn" data-id="${bk.id}">
            ${canSettle ? "Settle" : "Ledger"}
          </button>
          ${
            isAdmin() && bk.status !== "returned"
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

  tbody.querySelectorAll(".bk-view-btn").forEach((btn) => {
    btn.addEventListener("click", () => openSettlementModal(Number(btn.dataset.id)));
  });

  tbody.querySelectorAll(".bk-del-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleDeleteBooking(Number(btn.dataset.id)));
  });
}

function renderCustomersTable() {
  const tbody = el("customers-tbody");
  if (!state.customers.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">No customers found.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.customers
    .map(
      (c) => `
      <tr>
        <td style="font-weight:600;">${escapeHtml(c.name)}</td>
        <td class="mono-num nowrap">${escapeHtml(c.phone)}</td>
        <td>${escapeHtml(c.organization || "Walk-in")}</td>
        <td>${escapeHtml(c.address || "—")}</td>
        <td class="mono-num nowrap">${escapeHtml(c.nid_or_ref || "—")}</td>
      </tr>
    `
    )
    .join("");
}

function renderKnowledgeChunks() {
  const box = el("knowledge-list");
  if (!state.knowledgeChunks.length) {
    box.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No knowledge chunks loaded yet.</div>`;
    return;
  }
  box.innerHTML = state.knowledgeChunks
    .map(
      (chunk) => `
      <div class="ledger-box" style="margin-top:0;">
        <div style="font-weight:700;font-size:14px;">${escapeHtml(chunk.title || "Policy Chunk")}</div>
        <div class="mono-num" style="font-size:12px;color:var(--ink-muted);margin-bottom:6px;">
          ${escapeHtml(chunk.source_doc || "")}
        </div>
        <div style="font-size:13px;">${escapeHtml(chunk.content)}</div>
      </div>
    `
    )
    .join("");
}

function renderChat() {
  const list = el("chat-messages");
  list.innerHTML = state.chatMessages
    .map((m) => {
      const bubbleClass = m.role === "user" ? "chat-bubble-user" : "chat-bubble-assistant";
      const toolBadges = (m.tools_used || [])
        .map((t) => `<span class="badge badge-teal">Tool: ${escapeHtml(t)}</span>`)
        .join("");
      const sourceBadges = (m.sources || [])
        .map((s) => `<span class="badge badge-neutral">RAG: ${escapeHtml(s)}</span>`)
        .join("");
      const meta = toolBadges || sourceBadges ? `<div class="chat-meta">${toolBadges}${sourceBadges}</div>` : "";
      return `<div class="chat-bubble ${bubbleClass}">${escapeHtml(m.content)}${meta}</div>`;
    })
    .join("");
  list.scrollTop = list.scrollHeight;
}

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.setAttribute("aria-selected", btn.dataset.tab === tabName ? "true" : "false");
  });
  for (const name of ["inventory", "bookings", "customers", "knowledge"]) {
    el(`tab-${name}`).hidden = name !== tabName;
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

function openAuthModal(mode = "login") {
  const isReg = mode === "register";
  openModal(
    isReg ? "Create Account" : "Sign in to RentLedger BD",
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
                <option value="staff">Staff (Read + AI Chat)</option>
                <option value="admin">Admin (Owner / Full Writes)</option>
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
          <input id="auth-password" name="password" type="password" class="input" required minlength="6" />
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
      await loadLiveData();
    } catch (err) {
      form.querySelector('[name="password"]').value = "";
      showModalError(form, err.message || "Authentication failed", err.fieldErrors);
    }
  });
}

function openApiConfigModal() {
  openModal(
    "API Connection Settings",
    `
      <form id="api-config-form">
        <div class="field" style="margin-bottom:12px;">
          <label for="api-url-input">FastAPI Base URL</label>
          <input id="api-url-input" name="base_url" class="input mono-num" value="${escapeHtml(getDefaultBaseUrl())}" required />
          <span style="font-size:12px;color:var(--ink-muted);">
            Default for local dev: http://127.0.0.1:8000 (or same origin on Render).
          </span>
        </div>
        <div class="modal-footer" style="padding:12px 0 0;border-top:0;">
          <button type="submit" class="btn-primary">Save & reconnect</button>
        </div>
      </form>
    `
  );
  el("api-config-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = el("api-url-input").value;
    setApiBaseUrl(val);
    state.previewMode = false;
    closeModal();
    await bootstrap();
  });
}

function openEquipmentModal(existing = null) {
  const isEdit = Boolean(existing);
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
              ${["Seating", "Tables", "Sound", "Lighting", "Camera", "Power"]
                .map(
                  (c) =>
                    `<option value="${c}" ${existing?.category === c ? "selected" : ""}>${c}</option>`
                )
                .join("")}
            </select>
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
  attachBlurValidation(form);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      name: String(fd.get("name")).trim(),
      sku: String(fd.get("sku")).trim(),
      category: String(fd.get("category")),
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
      }
      closeModal();
    } catch (err) {
      showModalError(form, err.message, err.fieldErrors);
    }
  });
}

function openCustomerModal() {
  openModal(
    "Add Customer",
    `
      <form id="customer-form">
        <div class="grid-2">
          <div class="field">
            <label for="c-name">Customer name</label>
            <input id="c-name" name="name" class="input" required />
            <div class="field-error" data-field-error="name"></div>
          </div>
          <div class="field">
            <label for="c-phone">Phone number</label>
            <input id="c-phone" name="phone" class="input mono-num" required placeholder="017XXXXXXXX" />
            <div class="field-error" data-field-error="phone"></div>
          </div>
          <div class="field">
            <label for="c-org">Organization (optional)</label>
            <input id="c-org" name="organization" class="input" />
          </div>
          <div class="field">
            <label for="c-nid">NID / Ref (optional)</label>
            <input id="c-nid" name="nid_or_ref" class="input mono-num" />
          </div>
        </div>
        <div class="field" style="margin-top:12px;">
          <label for="c-addr">Address</label>
          <input id="c-addr" name="address" class="input" />
        </div>
        <div class="modal-footer" style="padding:14px 0 0;margin-top:14px;">
          <button type="submit" class="btn-primary">Save customer</button>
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
      organization: String(fd.get("organization") || "").trim(),
      nid_or_ref: String(fd.get("nid_or_ref") || "").trim(),
      address: String(fd.get("address") || "").trim(),
    };
    try {
      if (state.previewMode) {
        state.previewData.customers.unshift({ id: state.previewData.nextIds.customers++, ...payload });
        syncFromPreview();
      } else {
        await api.createCustomer(payload);
        await refreshCustomers();
      }
      closeModal();
    } catch (err) {
      showModalError(form, err.message, err.fieldErrors);
    }
  });
}

function openBookingModal() {
  const customerOpts = state.customers
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.phone)})</option>`)
    .join("");
  const eqOpts = state.equipment
    .map((e) => `<option value="${e.id}">${escapeHtml(e.name)} (Max ${e.total_quantity})</option>`)
    .join("");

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
            <input id="bk-dep" name="deposit_paid_bdt" type="number" min="0" class="input mono-num" value="5000" required />
          </div>
          <div class="field">
            <label for="bk-s">Start date</label>
            <input id="bk-s" name="start_date" type="date" class="input" value="${todayIso()}" required />
          </div>
          <div class="field">
            <label for="bk-e">End date</label>
            <input id="bk-e" name="end_date" type="date" class="input" value="${todayIso()}" required />
          </div>
        </div>

        <div style="margin-top:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:13px;">Equipment Items</strong>
            <button type="button" id="add-bk-row-btn" class="btn-secondary btn-sm">+ Add item</button>
          </div>
          <div id="bk-items-rows" style="display:flex;flex-direction:column;gap:8px;"></div>
        </div>

        <div class="modal-footer" style="padding:14px 0 0;margin-top:14px;">
          <button type="submit" class="btn-primary">Confirm booking</button>
        </div>
      </form>
    `
  );

  const rowsWrap = el("bk-items-rows");
  function appendRow() {
    const row = document.createElement("div");
    row.className = "grid-2";
    row.style.gridTemplateColumns = "1fr 110px";
    row.innerHTML = `
      <select class="select bk-item-eq">${eqOpts}</select>
      <input type="number" min="1" value="1" class="input mono-num bk-item-qty" aria-label="Quantity" />
    `;
    rowsWrap.appendChild(row);
  }
  appendRow();
  el("add-bk-row-btn").addEventListener("click", appendRow);

  const form = el("booking-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const items = [];
    rowsWrap.querySelectorAll(".grid-2").forEach((r) => {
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
      }
      closeModal();
    } catch (err) {
      showModalError(form, err.message, err.fieldErrors);
    }
  });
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
        <div class="field" style="margin-top:10px;">
          <label for="st-notes">Return condition & damage notes</label>
          <textarea id="st-notes" name="damage_notes" class="textarea" ${canSettle ? "" : "disabled"}>${escapeHtml(bk.settlement?.damage_notes || "")}</textarea>
        </div>

        <div id="settle-ledger-preview" class="ledger-box"></div>

        ${
          canSettle
            ? `<div class="modal-footer" style="padding:14px 0 0;margin-top:14px;">
                 <button type="submit" class="btn-primary">Confirm return & settle</button>
               </div>`
            : ""
        }
      </form>
    `
  );

  function renderBreakdown() {
    const calc =
      bk.settlement && bk.status === "returned"
        ? bk.settlement
        : computeSettlementPreview(bk, el("st-date").value, el("st-dmg").value);
    const balance = calc.net_payable_bdt;
    const balanceText =
      balance >= 0
        ? `Customer pays extra: ${formatBdt(balance)}`
        : `Refund to customer: ${formatBdt(Math.abs(balance))}`;
    const balanceColor = balance > 0 ? "var(--danger)" : "var(--ok)";

    el("settle-ledger-preview").innerHTML = `
      <div class="ledger-row"><span>Rental charge</span><span class="mono-num">${formatBdt(calc.rental_charge_bdt)}</span></div>
      <div class="ledger-row"><span>Late fee (${calc.late_days} late days)</span><span class="mono-num">${formatBdt(calc.late_fee_bdt)}</span></div>
      <div class="ledger-row"><span>Damage charge</span><span class="mono-num">${formatBdt(calc.damage_charge_bdt)}</span></div>
      <div class="ledger-row"><span>Less security deposit paid</span><span class="mono-num">-${formatBdt(calc.deposit_applied_bdt)}</span></div>
      <div class="ledger-row total"><span>Final Settlement</span><span class="mono-num" style="color:${balanceColor};">${balanceText}</span></div>
    `;
  }

  renderBreakdown();
  if (canSettle) {
    el("st-date").addEventListener("input", renderBreakdown);
    el("st-dmg").addEventListener("input", renderBreakdown);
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
        }
        closeModal();
      } catch (err) {
        showModalError(form, err.message, err.fieldErrors);
      }
    });
  }
}

async function handleDeleteEquipment(id) {
  if (!window.confirm("Delete this equipment item?")) return;
  try {
    if (state.previewMode) {
      state.previewData.equipment = state.previewData.equipment.filter((e) => e.id !== id);
      syncFromPreview();
    } else {
      await api.deleteEquipment(id);
      await refreshEquipment();
    }
  } catch (err) {
    setBanner(err.message, "danger");
  }
}

async function handleDeleteBooking(id) {
  if (!window.confirm("Delete this booking?")) return;
  try {
    if (state.previewMode) {
      state.previewData.bookings = state.previewData.bookings.filter((b) => b.id !== id);
      syncFromPreview();
    } else {
      await api.deleteBooking(id);
      await Promise.all([refreshBookings(), refreshEquipment()]);
    }
  } catch (err) {
    setBanner(err.message, "danger");
  }
}

function handleLogout() {
  setToken("");
  state.user = null;
  if (state.previewMode) {
    state.previewMode = false;
  }
  renderAuthControls();
  updateConnectionUi();
  setBanner("Signed out.", "info");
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
  state.equipment = await api.listEquipment({
    search: el("eq-search").value,
    category: el("eq-category").value,
    start_date: el("eq-start").value,
    end_date: el("eq-end").value,
  });
  renderKpis();
  renderEquipmentTable();
}

async function refreshCustomers() {
  if (state.previewMode) return syncFromPreview();
  state.customers = await api.listCustomers({ search: el("cust-search").value });
  renderCustomersTable();
}

async function refreshBookings() {
  if (state.previewMode) return syncFromPreview();
  state.bookings = await api.listBookings({
    search: el("bk-search").value,
    status: el("bk-status").value,
  });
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
      setBanner("Sign in to load protected inventory and booking data.", "info");
    } else {
      setBanner(err.message, "warn");
    }
  }
  renderAll();
}

function renderAll() {
  updateConnectionUi();
  renderAuthControls();
  renderKpis();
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
  setBanner("");
  syncFromPreview();
}

async function handleChatSubmit(text) {
  const prompt = text.trim();
  if (!prompt) return;
  state.chatMessages.push({ role: "user", content: prompt });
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
      content: `Error (${err.status || "network"}): ${err.message}`,
      tools_used: [],
      sources: [],
    });
  } finally {
    el("chat-send-btn").disabled = false;
    renderChat();
  }
}

async function handleMcpProbe(method) {
  const out = el("mcp-output");
  if (state.previewMode) {
    const sample = {
      "tools/list": {
        tools: [
          { name: "check_equipment_availability", description: "Check remaining stock across dates" },
          { name: "calculate_booking_settlement", description: "Compute rental + late + damage - deposit" },
        ],
      },
      "resources/list": {
        resources: [{ uri: "rentledger://policies/summary", name: "Shop Policies & Damage Rate Card" }],
      },
      "prompts/list": {
        prompts: [{ name: "settlement_dispute_helper", description: "Draft itemized return breakdown" }],
      },
    };
    out.textContent = JSON.stringify(sample[method] || {}, null, 2);
    return;
  }
  out.textContent = `Querying POST /mcp (${method})...`;
  try {
    const res = await api.probeMcp(method);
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
      `FastAPI backend not reachable at ${getDefaultBaseUrl()}. Start your backend or click "Preview Sample Data" to explore the UI.`,
      "warn"
    );
  } else if (!state.user) {
    setBanner("Backend connected. Sign in with an Admin or Staff account to view live records.", "info");
  }
  renderAll();
}

function wireEvents() {
  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  el("api-config-btn").addEventListener("click", openApiConfigModal);
  el("preview-toggle-btn").addEventListener("click", () => {
    if (state.previewMode) {
      state.previewMode = false;
      state.user = null;
      bootstrap();
    } else {
      enablePreviewMode();
    }
  });
  el("exit-preview-btn").addEventListener("click", () => {
    state.previewMode = false;
    state.user = null;
    bootstrap();
  });

  el("modal-close-btn").addEventListener("click", closeModal);
  el("modal-backdrop").addEventListener("click", (e) => {
    if (e.target === el("modal-backdrop")) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el("modal-backdrop").hidden) closeModal();
  });

  el("equipment-filter-form").addEventListener("submit", (e) => {
    e.preventDefault();
    refreshEquipment().catch((err) => setBanner(err.message, "danger"));
  });
  el("eq-reset-btn").addEventListener("click", () => {
    el("eq-search").value = "";
    el("eq-category").value = "";
    el("eq-start").value = "";
    el("eq-end").value = "";
    refreshEquipment().catch((err) => setBanner(err.message, "danger"));
  });

  el("booking-filter-form").addEventListener("submit", (e) => {
    e.preventDefault();
    refreshBookings().catch((err) => setBanner(err.message, "danger"));
  });
  el("customer-filter-form").addEventListener("submit", (e) => {
    e.preventDefault();
    refreshCustomers().catch((err) => setBanner(err.message, "danger"));
  });

  el("add-equipment-btn").addEventListener("click", () => openEquipmentModal());
  el("add-customer-btn").addEventListener("click", openCustomerModal);
  el("add-booking-btn").addEventListener("click", openBookingModal);
  el("refresh-knowledge-btn").addEventListener("click", refreshKnowledge);

  document.querySelectorAll(".mcp-probe-btn").forEach((btn) => {
    btn.addEventListener("click", () => handleMcpProbe(btn.dataset.method));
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
