import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import app from "../server.js";
import User from "../models/User.js";
import { getDummyPasswordHash, hashPassword } from "../config/password.js";
import { signToken, verifyToken } from "../config/jwt.js";

const testSecret = "auth-route-test-secret-with-more-than-32-chars";
let server;
let baseUrl;
let originalFindOne;
let originalFindById;
let originalJwtSecret;
let loginUser;
let currentUser;
let storedUser;
let lastQuery;
let selectedFields;

before(async () => {
  originalFindOne = User.findOne;
  originalFindById = User.findById;
  originalJwtSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = testSecret;
  await getDummyPasswordHash();

  loginUser = new User({
    email: "reader@example.com",
    passwordHash: await hashPassword("correct horse battery"),
    role: "user"
  });
  loginUser._id = "65a123456789012345678901";
  storedUser = loginUser;
  currentUser = loginUser;

  User.findOne = query => {
    lastQuery = query;
    return {
      select(fields) {
        selectedFields = fields;
        return Promise.resolve(loginUser);
      }
    };
  };
  User.findById = async id => id === currentUser?.id || id === currentUser?._id.toString()
    ? currentUser
    : null;

  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  User.findOne = originalFindOne;
  User.findById = originalFindById;
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
  await new Promise(resolve => server?.close(resolve));
});

async function login(body) {
  return fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

async function getMe(token) {
  return fetch(`${baseUrl}/api/me`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
}

test("logs in with a normalized email and returns a safe user with a JWT", async () => {
  loginUser = currentUser;
  const response = await login({ email: " Reader@Example.com ", password: "correct horse battery" });
  const data = await response.json();
  const claims = verifyToken(data.token);

  assert.equal(response.status, 200);
  assert.deepEqual(lastQuery, { email: "reader@example.com" });
  assert.equal(selectedFields, "+passwordHash");
  assert.equal(data.user.email, "reader@example.com");
  assert.equal(data.user.role, "user");
  assert.equal("passwordHash" in data.user, false);
  assert.equal(claims.sub, currentUser.id);
  assert.equal(claims.role, "user");
});

test("uses the same 401 response for unknown emails and incorrect passwords", async () => {
  loginUser = currentUser;
  const wrongPassword = await login({ email: "reader@example.com", password: "incorrect horse battery" });
  const wrongStatus = wrongPassword.status;
  const wrongHeader = wrongPassword.headers.get("www-authenticate");
  const wrongBody = await wrongPassword.json();

  loginUser = null;
  const unknownEmail = await login({ email: "unknown@example.com", password: "incorrect horse battery" });

  assert.equal(unknownEmail.status, wrongStatus);
  assert.equal(unknownEmail.headers.get("www-authenticate"), wrongHeader);
  assert.deepEqual(await unknownEmail.json(), wrongBody);
  assert.equal(wrongStatus, 401);
  assert.equal(wrongHeader, "Bearer");
});

test("returns 400 when login fields are missing or not strings", async () => {
  const missing = await login({ email: "reader@example.com" });
  const nonString = await login({ email: 12, password: "correct horse battery" });

  assert.equal(missing.status, 400);
  assert.equal(nonString.status, 400);
});

test("returns the authenticated database user from GET /api/me", async () => {
  loginUser = storedUser;
  currentUser = storedUser;
  const token = signToken(currentUser);
  const response = await getMe(token);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.id, currentUser.id);
  assert.equal(data.role, "user");
  assert.equal("passwordHash" in data, false);
});

test("returns a generic 401 for missing, malformed, tampered, expired, or unknown-user tokens", async () => {
  currentUser = storedUser;
  const valid = signToken(currentUser);
  const [header, payload, signature] = valid.split(".");
  const tamperedPayload = Buffer.from(JSON.stringify({ sub: currentUser.id, role: "admin" })).toString("base64url");
  const expired = jwt.sign({ role: "user" }, testSecret, {
    algorithm: "HS256",
    subject: currentUser.id,
    expiresIn: "-1s"
  });
  const responses = await Promise.all([
    getMe(),
    getMe("not-a-jwt"),
    getMe(`${header}.${tamperedPayload}.${signature}`),
    getMe(expired)
  ]);

  currentUser = null;
  responses.push(await getMe(valid));

  for (const response of responses) {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("www-authenticate"), "Bearer");
    assert.deepEqual(await response.json(), { error: "Authentication required" });
  }
});

test("passes database errors during current-user lookup to the 500 handler", async () => {
  User.findById = async () => {
    throw new Error("Simulated database failure");
  };
  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    const response = await getMe(signToken(storedUser));
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Internal server error" });
  } finally {
    console.error = originalConsoleError;
  }
});
