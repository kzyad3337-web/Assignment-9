const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000/api";

export async function request(endpoint, options = {}) {
  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  if (response.status === 204) return null;

  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || data.message || `Request failed: ${response.status}`);
    error.status = response.status;
    error.details = data.details || [];
    throw error;
  }

  if (response.headers.has("X-Total-Count")) {
    data.totalCount = Number(response.headers.get("X-Total-Count"));
  }
  return data;
}
