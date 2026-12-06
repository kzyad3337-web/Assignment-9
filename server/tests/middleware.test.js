import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import mongoose from "mongoose";
import { requestLogger, validateId } from "../middleware/auth.js";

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
