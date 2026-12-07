import { request } from "./request.js";

export function register(credentials) {
  return request("/auth/register", { method: "POST", body: JSON.stringify(credentials) });
}

export function login(credentials) {
  return request("/auth/login", { method: "POST", body: JSON.stringify(credentials) });
}

export function getCurrentUser() {
  return request("/me");
}
