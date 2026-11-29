import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import app from "../server.js";
import Author from "../models/Author.js";
import Book from "../models/Book.js";
import { connectDB } from "../config/database.js";

let server, base, authorId, bookId;
const unique = `API Test ${Date.now()}`;
async function request(path, options) { return fetch(`${base}${path}`, options); }
async function json(response) { return response.json(); }
before(async () => {
  await connectDB();
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
  const author = await Author.create({ name: unique, born: 1980 }); authorId = author.id;
});
after(async () => {
  if (bookId) await Book.findByIdAndDelete(bookId);
  if (authorId) await Author.findByIdAndDelete(authorId);
  await new Promise(resolve => server?.close(resolve));
  await mongoose.disconnect();
});

test("GET books returns paginated populated data", async () => { const r = await request("/books?limit=2&page=1"); const d = await json(r); assert.equal(r.status, 200); assert.ok(Array.isArray(d.data)); assert.equal(d.pagination.currentPage, 1); });
test("GET books rejects invalid filters", async () => { const r = await request("/books?genre=bogus"); assert.equal(r.status, 400); });
test("POST books creates a MongoDB book", async () => { const r = await request("/books", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({title:unique, author:authorId, year:2020, genre:"fiction", tags:["Testing"]}) }); const d = await json(r); assert.equal(r.status,201); assert.equal(d.title,unique); assert.equal(d.author.name,unique); bookId=d.id; });
test("GET book retrieves created record", async () => { const r=await request(`/books/${bookId}`); assert.equal(r.status,200); assert.equal((await json(r)).id,bookId); });
test("POST books rejects missing required fields", async () => { const r=await request("/books",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title:"Missing fields"})}); assert.equal(r.status,400); });
test("PATCH books updates partial fields", async () => { const r=await request(`/books/${bookId}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({read:true,rating:4})}); assert.equal(r.status,200); const d=await json(r); assert.equal(d.read,true); assert.equal(d.rating,4); });
test("PATCH books rejects rating on unread book", async () => { const r=await request(`/books/${bookId}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({read:false,rating:4})}); assert.equal(r.status,400); });
test("PUT books replaces record", async () => { const r=await request(`/books/${bookId}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({title:unique,author:authorId,year:2021,genre:"science",read:false,rating:null,tags:["testing"]})}); assert.equal(r.status,200); assert.equal((await json(r)).year,2021); });
test("GET books supports tag filter", async () => { const r=await request("/books?tag=testing"); const d=await json(r); assert.equal(r.status,200); assert.ok(d.data.some(b=>b.id===bookId)); });
test("GET tags aggregates tag counts", async () => { const r=await request("/tags"); const d=await json(r); assert.equal(r.status,200); assert.ok(d.some(t=>t.name==="testing")); });
test("GET stats returns counts", async () => { const r=await request("/stats"); const d=await json(r); assert.equal(r.status,200); assert.ok(d.totalBooks>=1); assert.ok("booksByGenre" in d); });
test("author deletion is blocked while books exist", async () => { const r=await request(`/authors/${authorId}`,{method:"DELETE"}); assert.equal(r.status,409); });
test("author endpoints validate IDs", async () => { const r=await request("/authors/not-an-id"); assert.equal(r.status,400); });
test("DELETE book removes MongoDB record", async () => { const r=await request(`/books/${bookId}`,{method:"DELETE"}); assert.equal(r.status,204); bookId=null; });
test("author can be deleted after its books are removed", async () => { const r=await request(`/authors/${authorId}`,{method:"DELETE"}); assert.equal(r.status,200); authorId=null; });
