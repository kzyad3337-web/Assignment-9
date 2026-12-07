const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000/api";
const SESSION_KEY = "reading-list-session";
let accessToken = null;
let unauthorizedHandler = null;

export function setAccessToken(token) {
  accessToken = token || null;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

function getStoredToken() {
  if (accessToken) return accessToken;
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    return typeof session?.token === "string" ? session.token : null;
  } catch {
    return null;
  }
}

export async function request(endpoint, options = {}) {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_URL}${endpoint}`, { ...options, headers });

  if (response.status === 204) return null;

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    if (response.status === 401 && token && unauthorizedHandler) unauthorizedHandler();
    const error = new Error(data?.error || data?.message || `Request failed: ${response.status}`);
    error.status = response.status;
    error.details = data?.details || [];
    throw error;
  }

  if (response.headers.has("X-Total-Count")) {
    data.totalCount = Number(response.headers.get("X-Total-Count"));
  }
  return data;
}
