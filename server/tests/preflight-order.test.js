import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cors from "cors";
import { requireAuth } from "../middleware/auth.js";

const origin = "http://localhost:5173";
const testSecret = "preflight-order-test-secret-more-than-32-characters";

async function withServer(corsFirst, run) {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = testSecret;
  const app = express();
  if (corsFirst) app.use(cors({ origin }));
  app.use(requireAuth);
  if (!corsFirst) app.use(cors({ origin }));
  app.get("/api/protected", (_req, res) => res.json({ ok: true }));

  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  try {
    return await run(`http://127.0.0.1:${server.address().port}/api/protected`);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
}

async function sendPreflight(url) {
  return fetch(url, {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "Authorization"
    }
  });
}

test("CORS before auth accepts an Authorization preflight without a token", async () => {
  await withServer(true, async url => {
    const response = await sendPreflight(url);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.match(response.headers.get("access-control-allow-headers"), /authorization/i);
  });
});

test("auth before CORS rejects the preflight before CORS headers can be added", async () => {
  await withServer(false, async url => {
    const response = await sendPreflight(url);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("www-authenticate"), "Bearer");
  });
});
