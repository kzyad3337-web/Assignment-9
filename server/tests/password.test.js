import test from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  PASSWORD_HASH_COST,
  validatePassword,
  verifyPassword
} from "../config/password.js";

test("accepts passwords at the minimum character length", () => {
  assert.equal(validatePassword("12345678"), undefined);
});

test("measures the 72-byte limit using UTF-8 bytes", () => {
  assert.equal(validatePassword("é".repeat(36)), undefined);
  assert.throws(() => validatePassword("é".repeat(37)), /72 bytes/);
});

test("rejects non-string and too-short passwords", () => {
  assert.throws(() => validatePassword(null), /must be a string/);
  assert.throws(() => validatePassword("short"), /at least 8 characters/);
});

test("hashes passwords with bcrypt cost factor 12", async () => {
  const password = "correct horse battery";
  const passwordHash = await hashPassword(password);

  assert.equal(PASSWORD_HASH_COST, 12);
  assert.match(passwordHash, /^\$2[aby]\$12\$/);
  assert.notEqual(passwordHash, password);
});

test("rejects invalid passwords before hashing", async () => {
  await assert.rejects(hashPassword("short"), /at least 8 characters/);
  await assert.rejects(hashPassword("é".repeat(37)), /72 bytes/);
});

test("verifies the original password and rejects a different one", async () => {
  const passwordHash = await hashPassword("correct horse battery");

  assert.equal(await verifyPassword("correct horse battery", passwordHash), true);
  assert.equal(await verifyPassword("incorrect horse battery", passwordHash), false);
});

test("does not compare passwords longer than bcrypt's byte limit", async () => {
  const passwordHash = await hashPassword("correct horse battery");

  assert.equal(await verifyPassword("é".repeat(37), passwordHash), false);
});
