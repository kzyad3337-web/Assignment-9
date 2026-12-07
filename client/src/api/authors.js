import { request } from "./request.js";

export function getAuthors(options = {}) { return request("/authors", { signal: options.signal }); }
export function createAuthor(data) { return request("/authors", { method: "POST", body: JSON.stringify(data) }); }
export function updateAuthor(id, data) { return request(`/authors/${id}`, { method: "PATCH", body: JSON.stringify(data) }); }
export function deleteAuthor(id) { return request(`/authors/${id}`, { method: "DELETE" }); }
