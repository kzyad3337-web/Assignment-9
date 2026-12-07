import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import app from "../server.js";
import Author from "../models/Author.js";
import Book from "../models/Book.js";
import User from "../models/User.js";
import { hashPassword } from "../config/password.js";
import { signToken } from "../config/jwt.js";
import { connectDB } from "../config/database.js";

let server, base, authorId, bookId, temporaryAuthorId, testUserId, adminUserId, authToken, adminToken;
let originalJwtSecret;
const unique = `API Test ${Date.now()}`;
async function request(path, options = {}) {
  const { token, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers || {});
  const selectedToken = token === "admin" ? adminToken : token === null ? null : authToken;
  if (selectedToken && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${selectedToken}`);
  return fetch(`${base}${path}`, { ...fetchOptions, headers });
}
async function json(response) { return response.json(); }
before(async () => {
  originalJwtSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "api-test-secret-with-more-than-32-characters";
  await connectDB();
  await Promise.all([Author.init(), Book.init(), User.init()]);
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
  const author = await Author.create({ name: unique, born: 1980 }); authorId = author.id;
  const user = await User.create({ email: `api-test-${Date.now()}@example.test`, passwordHash: await hashPassword("api-test-password") });
  testUserId = user.id;
  authToken = signToken(user);
  const admin = await User.create({ email: `api-admin-${Date.now()}@example.test`, passwordHash: await hashPassword("api-test-password"), role: "admin" });
  adminUserId = admin.id;
  adminToken = signToken(admin);
  const baseline = await Book.create({ title: `${unique} baseline`, author: author._id, owner: user._id, year: 2019, genre: "fiction", read: true, rating: 4, tags: ["baseline"] });
  assert.ok(baseline.id);
});
after(async () => {
  if (testUserId) await Book.deleteMany({ owner: testUserId });
  if (testUserId) await User.findByIdAndDelete(testUserId);
  if (adminUserId) await User.findByIdAndDelete(adminUserId);
  if (authorId) await Author.findByIdAndDelete(authorId);
  if (temporaryAuthorId) await Author.findByIdAndDelete(temporaryAuthorId);
  await new Promise(resolve => server?.close(resolve));
  await mongoose.disconnect();
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

test("GET books returns an array of populated books and X-Total-Count", async () => { const r = await request("/books?limit=2&page=1"); const d = await json(r); assert.equal(r.status, 200); assert.ok(Array.isArray(d)); assert.ok(d[0].author.name); assert.equal(Number(r.headers.get("x-total-count")), await Book.countDocuments({ owner: testUserId })); });
test("GET books rejects invalid filters", async () => { const r = await request("/books?genre=bogus"); assert.equal(r.status, 400); });
test("POST books creates a MongoDB book and returns Location", async () => { const r = await request("/books", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({title:unique, author:authorId, year:2020, genre:"fiction", tags:[" Testing "]}) }); const d = await json(r); assert.equal(r.status,201); assert.equal(r.headers.get("location"),`/api/books/${d.id}`); assert.equal(d.title,unique); assert.equal(d.author.name,unique); assert.deepEqual(d.tags,["testing"]); bookId=d.id; });
test("duplicate book title and author return 409 through the case-insensitive unique index", async () => { const r=await request("/books",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title:unique.toUpperCase(),author:authorId,year:2020,genre:"fiction"})}); const d=await json(r); assert.equal(r.status,409); assert.equal(typeof d.error,"string"); });
test("GET book retrieves created record", async () => { const r=await request(`/books/${bookId}`); assert.equal(r.status,200); assert.equal((await json(r)).id,bookId); });
test("GET books distinguishes a malformed author ID", async () => { const r=await request("/books?author=not-an-id"); assert.equal(r.status,400); assert.deepEqual(await json(r),{error:"Invalid author ID"}); });
test("GET book distinguishes invalid and valid-but-missing IDs", async () => { const invalid=await request("/books/not-an-id"); assert.equal(invalid.status,400); assert.deepEqual(await json(invalid),{error:"Invalid book ID"}); const missing=await request(`/books/${new mongoose.Types.ObjectId()}`); assert.equal(missing.status,404); assert.deepEqual(await json(missing),{error:"Book not found"}); });
test("GET books escapes search text as a literal title substring", async () => { const r=await request("/books?q=."); assert.equal(r.status,200); assert.deepEqual(await json(r),[]); });
test("X-Total-Count is exposed to the single allowed browser origin", async () => { const r=await request("/books",{headers:{Origin:"http://localhost:5173"}}); assert.equal(r.headers.get("access-control-allow-origin"),"http://localhost:5173"); assert.match(r.headers.get("access-control-expose-headers"),/X-Total-Count/i); });
test("POST books rejects missing required fields", async () => { const r=await request("/books",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title:"Missing fields"})}); assert.equal(r.status,400); });
test("malformed JSON returns a 400 JSON error response", async () => {
  const response = await request("/books", { method: "POST", headers: { "content-type": "application/json" }, body: '{"title":' });
  assert.equal(response.status, 400);
  assert.match(response.headers.get("content-type"), /application\/json/i);
  assert.deepEqual(await json(response), { error: "Invalid JSON format" });
});
test("POST books distinguishes a valid but nonexistent author", async () => { const r=await request("/books",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title:`${unique} no author`,author:new mongoose.Types.ObjectId(),year:2020})}); assert.equal(r.status,404); assert.deepEqual(await json(r),{error:"Author not found"}); });
test("unknown resource fields are ignored by Mongoose strict mode", async () => { const r=await request("/books",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title:`${unique} strict`,author:authorId,year:2020,mystery:"ignored"})}); assert.equal(r.status,201); const d=await json(r); assert.equal("mystery" in d,false); const deleted=await request(`/books/${d.id}`,{method:"DELETE"}); assert.equal(deleted.status,204); });
test("PATCH books updates partial fields", async () => { const r=await request(`/books/${bookId}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({read:true,rating:4})}); assert.equal(r.status,200); const d=await json(r); assert.equal(d.read,true); assert.equal(d.rating,4); });
test("all required book query parameters are accepted including author", async () => { const r=await request(`/books?genre=fiction&read=true&author=${authorId}&tag=testing&q=${encodeURIComponent(unique)}&sort=rating&order=desc&limit=2&page=1`); const d=await json(r); assert.equal(r.status,200); assert.equal(d.length,1); assert.equal(d[0].id,bookId); });
test("GET books sorts multiple matching titles in both directions", async () => {
  const prefix = `${unique} sorting`;
  const titles = [`${prefix} A`, `${prefix} M`, `${prefix} Z`];
  const ids = [];
  try {
    for (const title of titles) {
      const response = await request("/books", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, author: authorId, year: 2020, genre: "fiction" }) });
      const location = response.headers.get("location");
      if (location) ids.push(location.split("/").pop());
      assert.equal(response.status, 201);
    }
    const query = `/books?q=${encodeURIComponent(prefix)}&sort=title&limit=10`;
    const ascending = await request(`${query}&order=asc`);
    const descending = await request(`${query}&order=desc`);
    assert.equal(ascending.status, 200);
    assert.equal(descending.status, 200);
    assert.deepEqual((await json(ascending)).map(book => book.title), titles);
    assert.deepEqual((await json(descending)).map(book => book.title), [...titles].reverse());
  } finally {
    if (ids.length) await Book.deleteMany({ _id: { $in: ids } });
  }
});
test("GET books uses a stable ID tie-breaker across pages with equal sort values", async () => {
  const prefix = `${unique} stable page`;
  const lowId = new mongoose.Types.ObjectId();
  const highId = new mongoose.Types.ObjectId();
  const ids = [lowId, highId];
  try {
    await Book.create([
      { _id: highId, title: `${prefix} B`, author: authorId, owner: testUserId, year: 2020, genre: "fiction" },
      { _id: lowId, title: `${prefix} A`, author: authorId, owner: testUserId, year: 2020, genre: "fiction" }
    ]);
    const query = `/books?q=${encodeURIComponent(prefix)}&sort=year&order=asc&limit=1`;
    const firstPage = await request(`${query}&page=1`);
    const secondPage = await request(`${query}&page=2`);
    assert.equal(firstPage.status, 200);
    assert.equal(secondPage.status, 200);
    assert.equal(firstPage.headers.get("x-total-count"), "2");
    assert.equal(secondPage.headers.get("x-total-count"), "2");
    assert.equal((await json(firstPage))[0].id, lowId.toHexString());
    assert.equal((await json(secondPage))[0].id, highId.toHexString());
  } finally {
    await Book.deleteMany({ _id: { $in: ids } });
  }
});
test("GET books paginates matching results and preserves the total count", async () => {
  const prefix = `${unique} pagination`;
  const titles = [`${prefix} A`, `${prefix} B`, `${prefix} C`];
  const ids = [];
  try {
    for (const title of titles) {
      const response = await request("/books", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, author: authorId, year: 2020, genre: "fiction" }) });
      const location = response.headers.get("location");
      if (location) ids.push(location.split("/").pop());
      assert.equal(response.status, 201);
    }
    const query = `/books?q=${encodeURIComponent(prefix)}&sort=title&order=asc&limit=2`;
    const firstPage = await request(`${query}&page=1`);
    const secondPage = await request(`${query}&page=2`);
    const outOfRangePage = await request(`${query}&page=3`);
    assert.equal(firstPage.status, 200);
    assert.equal(secondPage.status, 200);
    assert.equal(outOfRangePage.status, 200);
    assert.equal(firstPage.headers.get("x-total-count"), "3");
    assert.equal(secondPage.headers.get("x-total-count"), "3");
    assert.equal(outOfRangePage.headers.get("x-total-count"), "3");
    const first = await json(firstPage);
    const second = await json(secondPage);
    assert.deepEqual(first.map(book => book.title), titles.slice(0, 2));
    assert.deepEqual(second.map(book => book.title), titles.slice(2));
    assert.equal((await json(outOfRangePage)).length, 0);
    assert.equal(new Set([...first, ...second].map(book => book.id)).size, 3);
  } finally {
    if (ids.length) await Book.deleteMany({ _id: { $in: ids } });
  }
});
test("PATCH books rejects rating on unread book", async () => { const r=await request(`/books/${bookId}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({read:false,rating:4})}); assert.equal(r.status,400); });
test("PATCH rejects an invalid combined persisted state", async () => { const r=await request(`/books/${bookId}`,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({read:false})}); assert.equal(r.status,400); });
test("PUT books replaces record", async () => { const r=await request(`/books/${bookId}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({title:unique,author:authorId,year:2021,genre:"science",read:false,rating:null,tags:["testing"]})}); assert.equal(r.status,200); assert.equal((await json(r)).year,2021); });
test("PUT rejects incomplete replacement with JSON validation details", async () => { const r=await request(`/books/${bookId}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({title:unique})}); const d=await json(r); assert.equal(r.status,400); assert.equal(d.error,"Validation failed"); assert.ok(Array.isArray(d.details)); });
test("GET books supports tag filter", async () => { const r=await request("/books?tag=testing"); const d=await json(r); assert.equal(r.status,200); assert.ok(d.some(b=>b.id===bookId)); });
test("PUT replacement applies schema defaults to omitted optional fields", async () => { const r=await request(`/books/${bookId}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({title:unique,author:authorId,year:2022})}); const d=await json(r); assert.equal(r.status,200); assert.equal(d.genre,"other"); assert.equal(d.read,false); assert.equal(d.rating,null); assert.deepEqual(d.tags,[]); });
test("book schema rejects decimal years and ratings and more than five tags", async () => { const r=await request("/books",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({title:`${unique} invalid`,author:authorId,year:2021.5,read:true,rating:2.5,tags:["a","b","c","d","e","f"]})}); const d=await json(r); assert.equal(r.status,400); assert.equal(d.error,"Validation failed"); assert.ok(d.details.length>=3); });
test("GET tags aggregates tag counts for the signed-in user", async () => { const r=await request("/tags"); const d=await json(r); assert.equal(r.status,200); assert.ok(d.some(t=>t.name==="baseline")); });
test("GET stats returns the signed-in user's documented collection shape", async () => { const r=await request("/stats"); const d=await json(r); const owner={owner:new mongoose.Types.ObjectId(testUserId)}; const total=await Book.countDocuments(owner); const read=await Book.countDocuments({...owner,read:true}); const rated=await Book.aggregate([{$match:{...owner,rating:{$type:"number"}}},{$group:{_id:null,average:{$avg:"$rating"}}}]); const genres=await Book.aggregate([{$match:owner},{$group:{_id:"$genre",count:{$sum:1}}}]); assert.equal(r.status,200); assert.deepEqual(d,{total,read,unread:total-read,averageRating:rated[0]?Number(rated[0].average.toFixed(2)):null,byGenre:Object.fromEntries(genres.map(item=>[item._id,item.count]))}); });
test("author deletion is blocked while books exist", async () => { const r=await request(`/authors/${authorId}`,{method:"DELETE",token:"admin"}); assert.equal(r.status,409); });
test("author endpoints validate IDs", async () => { const r=await request("/authors/not-an-id"); assert.equal(r.status,400); });
test("POST authors returns validation details for an empty name and invalid birth year", async () => {
  const response = await request("/authors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "   ", born: 2020.5 }) });
  const data = await json(response);
  assert.equal(response.status, 400);
  assert.equal(data.error, "Validation failed");
  assert.ok(Array.isArray(data.details));
  assert.ok(data.details.some(detail => /name|required/i.test(detail)));
  assert.ok(data.details.some(detail => /Birth year must be an integer/i.test(detail)));
});
test("PUT authors returns validation details and does not persist invalid data", async () => {
  const response = await request(`/authors/${authorId}`, { method: "PATCH", token: "admin", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "   ", born: 2020.5 }) });
  const data = await json(response);
  assert.equal(response.status, 400);
  assert.equal(data.error, "Validation failed");
  assert.ok(Array.isArray(data.details));
  assert.ok(data.details.some(detail => /name|required/i.test(detail)));
  assert.ok(data.details.some(detail => /Birth year must be an integer/i.test(detail)));
  const savedAuthor = await json(await request(`/authors/${authorId}`));
  assert.equal(savedAuthor.name, unique);
  assert.equal(savedAuthor.born, 1980);
});
test("author lookup distinguishes a valid but missing ID", async () => { const r=await request(`/authors/${new mongoose.Types.ObjectId()}`); assert.equal(r.status,404); assert.deepEqual(await json(r),{error:"Author not found"}); });
test("authors are sorted by name and duplicate names return 409", async () => { const r=await request("/authors"); const d=await json(r); assert.equal(r.status,200); assert.deepEqual(d.map(a=>a.name),[...d.map(a=>a.name)].sort((a,b)=>a.localeCompare(b))); const duplicate=await request("/authors",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:unique.toUpperCase()})}); assert.equal(duplicate.status,409); assert.equal(typeof (await json(duplicate)).error,"string"); });
test("author CRUD creates, reads, updates and deletes an unused author", async () => { const created=await request("/authors",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:`${unique} temporary`,born:1990,ignored:"strict mode"})}); assert.equal(created.status,201); const a=await json(created); temporaryAuthorId=a.id; assert.equal("ignored" in a,false); assert.equal(created.headers.get("location"),`/api/authors/${a.id}`); assert.equal((await request(`/authors/${a.id}`)).status,200); const updated=await request(`/authors/${a.id}`,{method:"PATCH",token:"admin",headers:{"content-type":"application/json"},body:JSON.stringify({name:`${unique} changed`,born:1991})}); assert.equal(updated.status,200); assert.equal((await json(updated)).name,`${unique} changed`); const deleted=await request(`/authors/${a.id}`,{method:"DELETE",token:"admin"}); assert.equal(deleted.status,204); temporaryAuthorId=null; });
test("unknown API routes use the documented 404 JSON error", async () => { const r=await request("/does-not-exist"); assert.equal(r.status,404); assert.deepEqual(await json(r),{error:"Not found"}); });
test("DELETE book removes MongoDB record", async () => { const r=await request(`/books/${bookId}`,{method:"DELETE"}); assert.equal(r.status,204); bookId=null; });
test("author can be deleted after its books are removed", async () => { await Book.deleteMany({ owner: testUserId }); const r=await request(`/authors/${authorId}`,{method:"DELETE",token:"admin"}); assert.equal(r.status,204); authorId=null; });
