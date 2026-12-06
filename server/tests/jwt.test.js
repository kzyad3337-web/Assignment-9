import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import {
  DEFAULT_TOKEN_EXPIRY,
  getJwtConfig,
  signToken,
  verifyToken
} from "../config/jwt.js";

const validSecret = "test-only-secret-with-at-least-32-characters";

test("requires a JWT secret with at least 32 characters", () => {
  assert.throws(() => getJwtConfig({}), /JWT_SECRET/);
  assert.throws(() => getJwtConfig({ JWT_SECRET: "too-short" }), /32 characters/);
  assert.equal(getJwtConfig({ JWT_SECRET: validSecret }).expiresIn, DEFAULT_TOKEN_EXPIRY);
});

test("allows the token expiry to be configured", () => {
  const config = getJwtConfig({ JWT_SECRET: validSecret, JWT_EXPIRES_IN: "15m" });
  assert.equal(config.expiresIn, "15m");
});

test("signs a token with only the user ID and role as custom claims", () => {
  const token = signToken(
    { id: "user-123", role: "user", email: "private@example.com", passwordHash: "never-in-token" },
    { JWT_SECRET: validSecret }
  );
  const payload = verifyToken(token, { JWT_SECRET: validSecret });

  assert.equal(payload.sub, "user-123");
  assert.equal(payload.role, "user");
  assert.equal(payload.exp - payload.iat, 60 * 60);
  assert.deepEqual(Object.keys(payload).sort(), ["exp", "iat", "role", "sub"]);
});

test("rejects missing IDs and unsupported user roles", () => {
  assert.throws(() => signToken({ role: "user" }, { JWT_SECRET: validSecret }), /user ID and role/);
  assert.throws(() => signToken({ id: "user-123", role: "superadmin" }, { JWT_SECRET: validSecret }), /user ID and role/);
});

test("rejects a modified token signature", () => {
  const token = signToken({ id: "user-123", role: "user" }, { JWT_SECRET: validSecret });
  const [header, payload, signature] = token.split(".");
  const modifiedPayload = Buffer.from(JSON.stringify({ sub: "user-123", role: "admin" })).toString("base64url");

  assert.throws(() => verifyToken(`${header}.${modifiedPayload}.${signature}`, { JWT_SECRET: validSecret }));
});

test("pins verification to HS256", () => {
  const token = jwt.sign({ role: "user" }, validSecret, {
    algorithm: "HS384",
    subject: "user-123",
    expiresIn: "1h"
  });

  assert.throws(() => verifyToken(token, { JWT_SECRET: validSecret }));
});

test("rejects expired tokens", () => {
  const token = signToken(
    { id: "user-123", role: "user" },
    { JWT_SECRET: validSecret, JWT_EXPIRES_IN: "-1s" }
  );

  assert.throws(() => verifyToken(token, { JWT_SECRET: validSecret }), { name: "TokenExpiredError" });
});
