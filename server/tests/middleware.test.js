import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { signToken } from "../config/jwt.js";
import { requestLogger, requireAuth, requireRole, validateId } from "../middleware/auth.js";

const testSecret = "middleware-test-secret-with-more-than-32-chars";

function responseStub() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    set(name, value) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

function authRequest(token) {
  return { get: () => token ? `Bearer ${token}` : undefined };
}

async function withAuthState(run) {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  process.env.JWT_SECRET = testSecret;
  try {
    await run();
  } finally {
    User.findById = originalFindById;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
}

test("logs method, URL, status, and duration without logging headers or body", () => {
  const logs = [];
  const originalConsoleLog = console.log;
  const req = {
    method: "POST",
    originalUrl: "/api/auth/login",
    headers: { authorization: "Bearer private-token" },
    body: { password: "private-password" }
  };
  const res = new EventEmitter();
  res.statusCode = 200;
  let nextCalled = false;
  console.log = message => logs.push(message);

  try {
    requestLogger(req, res, () => { nextCalled = true; });
    res.statusCode = 401;
    res.emit("finish");
  } finally {
    console.log = originalConsoleLog;
  }

  assert.equal(nextCalled, true);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^POST \/api\/auth\/login 401 \d+\.\dms$/);
  assert.equal(logs[0].includes("private-token"), false);
  assert.equal(logs[0].includes("private-password"), false);
});

test("validateId continues for a valid MongoDB ObjectId", () => {
  let nextCalled = false;
  validateId("book")(
    { params: { id: new mongoose.Types.ObjectId().toHexString() } },
    {},
    () => { nextCalled = true; }
  );

  assert.equal(nextCalled, true);
});

test("validateId returns 400 for a malformed ID", () => {
  let statusCode;
  let responseBody;
  let nextCalled = false;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    }
  };

  validateId("author")(
    { params: { id: "not-an-object-id" } },
    response,
    () => { nextCalled = true; }
  );

  assert.equal(statusCode, 400);
  assert.deepEqual(responseBody, { error: "Invalid author ID" });
  assert.equal(nextCalled, false);
});

test("requireAuth loads the database user and does not trust the token role", async () => {
  await withAuthState(async () => {
    const databaseUser = { id: "user-1", role: "user" };
    User.findById = async () => databaseUser;
    const token = signToken({ id: databaseUser.id, role: "admin" });
    const req = authRequest(token);
    const res = responseStub();
    let nextCalled = false;

    await requireAuth(req, res, () => { nextCalled = true; });

    assert.equal(req.user, databaseUser);
    assert.equal(req.user.role, "user");
    assert.equal(nextCalled, true);
    assert.equal(res.statusCode, 200);
  });
});

test("requireAuth returns 401 with WWW-Authenticate for bad or missing tokens", async () => {
  await withAuthState(async () => {
    const valid = signToken({ id: "user-1", role: "user" });
    const [header, , signature] = valid.split(".");
    const payload = Buffer.from(JSON.stringify({ sub: "user-1", role: "admin" })).toString("base64url");
    const expired = jwt.sign({ role: "user" }, testSecret, {
      algorithm: "HS256",
      subject: "user-1",
      expiresIn: "-1s"
    });

    for (const token of [undefined, "not-a-token", `${header}.${payload}.${signature}`, expired]) {
      const res = responseStub();
      await requireAuth(authRequest(token), res, () => assert.fail("next must not run"));
      assert.equal(res.statusCode, 401);
      assert.equal(res.headers["www-authenticate"], "Bearer");
      assert.deepEqual(res.body, { error: "Authentication required" });
    }
  });
});

test("requireAuth returns 401 for a deleted user and passes other database errors onward", async () => {
  await withAuthState(async () => {
    const token = signToken({ id: "user-1", role: "user" });
    const res = responseStub();
    User.findById = async () => null;

    await requireAuth(authRequest(token), res, () => assert.fail("next must not run"));
    assert.equal(res.statusCode, 401);

    const databaseError = new Error("Database unavailable");
    User.findById = async () => { throw databaseError; };
    let passedError;
    await requireAuth(authRequest(token), responseStub(), error => { passedError = error; });
    assert.equal(passedError, databaseError);
  });
});

test("requireRole allows permitted roles and returns 403 for other authenticated users", () => {
  let nextCalled = false;
  const res = responseStub();
  requireRole("admin")({ user: { role: "admin" } }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  const denied = responseStub();
  requireRole("admin")({ user: { role: "user" } }, denied, () => assert.fail("next must not run"));
  assert.equal(denied.statusCode, 403);
  assert.deepEqual(denied.body, { error: "Forbidden" });
});
