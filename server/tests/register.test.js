import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import app from "../server.js";
import User from "../models/User.js";

let server;
let baseUrl;
let originalSave;
let saveBehavior;

before(async () => {
  originalSave = User.prototype.save;
  User.prototype.save = async function saveStub() {
    if (saveBehavior) return saveBehavior(this);
    return this;
  };

  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  User.prototype.save = originalSave;
  await new Promise(resolve => server?.close(resolve));
});

async function register(body) {
  return fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

test("registers a normal user and never returns the password hash", async () => {
  let savedUser;
  saveBehavior = user => {
    savedUser = user;
    return user;
  };

  const response = await register({
    email: "  New.Reader@Example.com ",
    password: "correct horse battery",
    role: "admin",
    unexpected: "ignored"
  });
  const data = await response.json();

  assert.equal(response.status, 201);
  assert.equal(data.email, "new.reader@example.com");
  assert.equal(data.role, "user");
  assert.equal(typeof data.id, "string");
  assert.equal("passwordHash" in data, false);
  assert.equal("password" in data, false);
  assert.equal(savedUser.role, "user");
  assert.equal(savedUser.unexpected, undefined);
  assert.match(savedUser.passwordHash, /^\$2[aby]\$12\$/);
});

test("rejects missing or non-string credentials", async () => {
  saveBehavior = null;

  const missing = await register({ email: "reader@example.com" });
  const nonString = await register({ email: 7, password: "correct horse battery" });

  assert.equal(missing.status, 400);
  assert.equal(nonString.status, 400);
});

test("rejects invalid emails and passwords outside the allowed range", async () => {
  const invalidEmail = await register({ email: "not-an-email", password: "correct horse battery" });
  const shortPassword = await register({ email: "reader@example.com", password: "short" });
  const longPassword = await register({ email: "reader@example.com", password: "é".repeat(37) });

  assert.equal(invalidEmail.status, 400);
  assert.equal(shortPassword.status, 400);
  assert.equal(longPassword.status, 400);
});

test("maps a MongoDB duplicate-key error to 409", async () => {
  saveBehavior = async () => {
    throw Object.assign(new Error("Duplicate email"), { code: 11000 });
  };

  const response = await register({ email: "duplicate@example.com", password: "correct horse battery" });
  const data = await response.json();

  assert.equal(response.status, 409);
  assert.equal(typeof data.error, "string");
});
