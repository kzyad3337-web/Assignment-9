import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "../seed.js";

function createModels() {
  const calls = { users: [], authors: [], books: [], deleted: [] };
  let id = 0;
  const model = key => ({
    async deleteMany(filter) { calls.deleted.push({ model: key, filter }); },
    async create(document) {
      calls[key].push(document);
      return { ...document, _id: `${key}-${++id}` };
    }
  });
  return { calls, UserModel: model("users"), AuthorModel: model("authors"), BookModel: model("books") };
}

test("seed validates demo and admin credentials before connecting", async () => {
  let connected = false;
  const connect = async () => { connected = true; };
  await assert.rejects(seed({ env: {}, connect }), /SEED_PASSWORD/);
  await assert.rejects(seed({ env: { SEED_PASSWORD: "valid-demo-password" }, connect }), /ADMIN_EMAIL/);
  await assert.rejects(seed({ env: { SEED_PASSWORD: "valid-demo-password", ADMIN_EMAIL: "admin@example.test" }, connect }), /ADMIN_PASSWORD/);
  await assert.rejects(seed({ env: { SEED_PASSWORD: "short", ADMIN_EMAIL: "admin@example.test", ADMIN_PASSWORD: "valid-admin-password" }, connect }), /at least 8/);
  assert.equal(connected, false);
});

test("seed clears the three collections and recreates owner-scoped sample data with an admin", async () => {
  const { calls, UserModel, AuthorModel, BookModel } = createModels();
  let connected = false, disconnected = false;
  const hashes = [];
  const originalLog = console.log;
  console.log = () => {};
  try {
    await seed({
      env: {
        SEED_PASSWORD: "valid-demo-password",
        ADMIN_EMAIL: " Admin@Example.Test ",
        ADMIN_PASSWORD: "valid-admin-password"
      },
      connect: async () => { connected = true; },
      disconnect: async () => { disconnected = true; },
      hash: async value => { hashes.push(value); return `bcrypt:${value}`; },
      UserModel,
      AuthorModel,
      BookModel
    });
  } finally {
    console.log = originalLog;
  }

  assert.equal(connected, true);
  assert.equal(disconnected, true);
  assert.deepEqual(calls.deleted, [
    { model: "books", filter: {} },
    { model: "authors", filter: {} },
    { model: "users", filter: {} }
  ]);
  assert.deepEqual(hashes, ["valid-demo-password", "valid-admin-password"]);
  assert.equal(calls.users.length, 3);
  assert.equal(calls.users.filter(user => user.role === "admin").length, 1);
  assert.equal(calls.users.find(user => user.role === "admin").email, "admin@example.test");
  assert.ok(calls.users.every(user => typeof user.passwordHash === "string" && !("password" in user)));
  assert.equal(calls.authors.length, 4);
  assert.equal(calls.books.length, 8);
  assert.ok(calls.books.every(book => book.owner && book.author));
  assert.equal(new Set(calls.books.map(book => String(book.owner))).size, 2);
});
