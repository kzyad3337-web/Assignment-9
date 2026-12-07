import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import app from "../server.js";
import Author from "../models/Author.js";
import Book from "../models/Book.js";
import User from "../models/User.js";
import { signToken } from "../config/jwt.js";

let server, base, authorId, saved, deleted, bookExists, sortValue;
const regularId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const users = new Map([
  [regularId.toString(), { _id: regularId, id: regularId.toString(), role: "user" }],
  [adminId.toString(), { _id: adminId, id: adminId.toString(), role: "admin" }]
]);
const original = {};

function token(role = "user") { return signToken({ id: role === "admin" ? adminId : regularId, role }); }
async function request(path, { role, ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (role !== null) headers.set("Authorization", `Bearer ${token(role)}`);
  if (options.body) headers.set("content-type", "application/json");
  return fetch(`${base}${path}`, { ...options, headers });
}

before(async () => {
  process.env.JWT_SECRET = "author-permissions-test-secret-more-than-32-characters";
  for (const [object, key] of [[User, "findById"], [Author, "find"], [Author, "findById"], [Book, "exists"]]) {
    original[`${object.modelName}.${key}`] = object[key];
  }
  original.save = Author.prototype.save;
  original.deleteOne = Author.prototype.deleteOne;
  User.findById = async id => users.get(id.toString()) || null;
  Author.find = () => ({ sort(value) { sortValue = value; return Promise.resolve([new Author({ _id: authorId, name: "Test Author", born: 1980 })]); } });
  Author.findById = async id => id.toString() === authorId.toString() ? new Author({ _id: authorId, name: "Test Author", born: 1980 }) : null;
  Author.prototype.save = async function () { saved = this; return this; };
  Author.prototype.deleteOne = async function () { deleted = true; return this; };
  Book.exists = async () => bookExists ? { _id: new mongoose.Types.ObjectId() } : null;
  authorId = new mongoose.Types.ObjectId();
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  await new Promise(resolve => server?.close(resolve));
  User.findById = original["User.findById"];
  Author.find = original["Author.find"];
  Author.findById = original["Author.findById"];
  Book.exists = original["Book.exists"];
  Author.prototype.save = original.save;
  Author.prototype.deleteOne = original.deleteOne;
  delete process.env.JWT_SECRET;
});

test("author reads require authentication and are available to regular users", async () => {
  assert.equal((await request("/authors", { role: null })).status, 401);
  const list = await request("/authors");
  assert.equal(list.status, 200);
  assert.deepEqual(sortValue, { name: 1 });
  assert.equal((await request(`/authors/${authorId}`)).status, 200);
});

test("regular users can create authors", async () => {
  saved = null;
  const response = await request("/authors", { method: "POST", body: JSON.stringify({ name: "Created Author", ignored: true }) });
  assert.equal(response.status, 201);
  assert.equal(saved.name, "Created Author");
  assert.equal("ignored" in saved, false);
  assert.match(response.headers.get("location"), /^\/api\/authors\//);
});

test("only admins can update or delete authors", async () => {
  saved = null; deleted = false;
  const patch = { method: "PATCH", body: JSON.stringify({ name: "Changed Author" }) };
  assert.equal((await request(`/authors/${authorId}`, patch)).status, 403);
  assert.equal((await request(`/authors/${authorId}`, { method: "DELETE" })).status, 403);
  assert.equal(saved, null);
  assert.equal(deleted, false);
  const response = await request(`/authors/${authorId}`, { ...patch, role: "admin" });
  assert.equal(response.status, 200);
  assert.equal(saved.name, "Changed Author");
});

test("admins cannot delete authors with books and can delete unused authors", async () => {
  deleted = false; bookExists = true;
  assert.equal((await request(`/authors/${authorId}`, { method: "DELETE", role: "admin" })).status, 409);
  assert.equal(deleted, false);
  bookExists = false;
  assert.equal((await request(`/authors/${authorId}`, { method: "DELETE", role: "admin" })).status, 204);
  assert.equal(deleted, true);
});
