import test from "node:test";
import assert from "node:assert/strict";
import { validateStartupConfig } from "../server.js";

test("startup configuration requires a JWT secret of at least 32 characters", () => {
  assert.throws(() => validateStartupConfig({}), /JWT_SECRET must be set/);
  assert.throws(() => validateStartupConfig({ JWT_SECRET: "too-short" }), /32 characters/);
});

test("startup configuration defaults token expiry to one hour and accepts an override", () => {
  assert.equal(validateStartupConfig({ JWT_SECRET: "a".repeat(32) }).expiresIn, "1h");
  assert.equal(validateStartupConfig({ JWT_SECRET: "a".repeat(32), JWT_EXPIRES_IN: "15m" }).expiresIn, "15m");
});
