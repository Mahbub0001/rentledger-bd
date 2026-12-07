const BASE_URL_KEY = "rentledger_api_base";
const TOKEN_KEY = "rentledger_auth_token";

export function getDefaultBaseUrl() {
  const saved = localStorage.getItem(BASE_URL_KEY);
  if (saved) return saved.replace(/\/+$/, "");
  if (window.location.protocol.startsWith("http") && window.location.port !== "5500") {
    return window.location.origin;
  }
  return "http://127.0.0.1:8000";
}

export function setApiBaseUrl(url) {
  const clean = url.trim().replace(/\/+$/, "");
  localStorage.setItem(BASE_URL_KEY, clean);
  return clean;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  constructor(status, message, fieldErrors = {}) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

async function request(path, { method = "GET", body = null, auth = true } = {}) {
  const baseUrl = getDefaultBaseUrl();
  const headers = { Accept: "application/json" };
  if (body !== null) {
    headers["Content-Type"] = "application/json";
  }
  if (auth) {
    const token = getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, `Cannot reach API server at ${baseUrl}`);
  }

  if (response.status === 204) {
    return null;
  }

  let data = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    data = await response.json().catch(() => null);
  } else {
    const text = await response.text().catch(() => "");
    data = text ? { detail: text } : null;
  }

  if (!response.ok) {
    const fieldErrors = {};
    let message = `Request failed (${response.status})`;
    if (data && Array.isArray(data.detail)) {
      for (const item of data.detail) {
        const key = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : "form";
        fieldErrors[key] = item.msg || "Invalid value";
      }
      message = "Please fix the highlighted fields.";
    } else if (data && typeof data.detail === "string") {
      message = data.detail;
    } else if (data && typeof data.message === "string") {
      message = data.message;
    }
    throw new ApiError(response.status, message, fieldErrors);
  }

  return data;
}

function buildQuery(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v).trim());
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export const api = {
  checkHealth() {
    return request("/api/v1/auth/me", { method: "GET" }).catch((err) => {
      if (err.status === 401 || err.status === 403 || err.status === 404) {
        return { reachable: true, authenticated: false };
      }
      throw err;
    });
  },

  register(payload) {
    return request("/api/v1/auth/register", { method: "POST", body: payload, auth: false });
  },

  login(payload) {
    return request("/api/v1/auth/login", { method: "POST", body: payload, auth: false });
  },

  me() {
    return request("/api/v1/auth/me");
  },

  listEquipment(filters) {
    return request(`/api/v1/equipment${buildQuery(filters)}`);
  },

  createEquipment(payload) {
    return request("/api/v1/equipment", { method: "POST", body: payload });
  },

  updateEquipment(id, payload) {
    return request(`/api/v1/equipment/${id}`, { method: "PATCH", body: payload });
  },

  deleteEquipment(id) {
    return request(`/api/v1/equipment/${id}`, { method: "DELETE" });
  },

  listCustomers(filters) {
    return request(`/api/v1/customers${buildQuery(filters)}`);
  },

  createCustomer(payload) {
    return request("/api/v1/customers", { method: "POST", body: payload });
  },

  updateCustomer(id, payload) {
    return request(`/api/v1/customers/${id}`, { method: "PATCH", body: payload });
  },

  deleteCustomer(id) {
    return request(`/api/v1/customers/${id}`, { method: "DELETE" });
  },

  listBookings(filters) {
    return request(`/api/v1/bookings${buildQuery(filters)}`);
  },

  getBooking(id) {
    return request(`/api/v1/bookings/${id}`);
  },

  createBooking(payload) {
    return request("/api/v1/bookings", { method: "POST", body: payload });
  },

  updateBooking(id, payload) {
    return request(`/api/v1/bookings/${id}`, { method: "PATCH", body: payload });
  },

  deleteBooking(id) {
    return request(`/api/v1/bookings/${id}`, { method: "DELETE" });
  },

  settleBooking(id, payload) {
    return request(`/api/v1/bookings/${id}/settle`, { method: "POST", body: payload });
  },

  chat(messages) {
    return request("/api/v1/chat", { method: "POST", body: { messages } });
  },

  listKnowledgeChunks() {
    return request("/api/v1/knowledge/chunks");
  },

  probeMcp(method, params = {}) {
    return request("/mcp", {
      method: "POST",
      body: { jsonrpc: "2.0", id: Date.now(), method, params },
    });
  },
};
