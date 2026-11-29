import { request } from "./request.js";

export function getBooks(params = {}, options = {}) {
  const query = new URLSearchParams(params).toString();
  return request(`/books${query ? `?${query}` : ""}`, { signal: options.signal }).then(books => {
    const totalCount = books.totalCount;
    const limit = Number(params.limit || 50);
    const currentPage = Number(params.page || 1);
    return { data: books, totalCount, pagination: { totalBooks: totalCount, totalPages: Math.ceil(totalCount / limit), currentPage, limit } };
  });
}
export function getBook(id) { return request(`/books/${id}`); }
export function createBook(data) { return request("/books", { method: "POST", body: JSON.stringify(data) }); }
export function updateBook(id, data) { return request(`/books/${id}`, { method: "PUT", body: JSON.stringify(data) }); }
export function patchBook(id, changes) { return request(`/books/${id}`, { method: "PATCH", body: JSON.stringify(changes) }); }
export function deleteBook(id) { return request(`/books/${id}`, { method: "DELETE" }); }
export function getStats(options = {}) { return request("/stats", { signal: options.signal }); }
export function getTags(options = {}) { return request("/tags", { signal: options.signal }); }
