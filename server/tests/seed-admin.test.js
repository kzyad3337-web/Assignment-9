import test from "node:test";
import assert from "node:assert/strict";
import { seedAdmin } from "../seed-admin.js";

test("admin provisioning requires its email and a valid seed password before connecting", async () => {
  let connected = false;
  const connect = async () => { connected = true; };
  await assert.rejects(seedAdmin({ env: {}, connect }), /ADMIN_EMAIL/);
  await assert.rejects(seedAdmin({ env: { ADMIN_EMAIL: "admin@example.test" }, connect }), /ADMIN_PASSWORD/);
  await assert.rejects(seedAdmin({ env: { ADMIN_EMAIL: "admin@example.test", ADMIN_PASSWORD: "tiny" }, connect }), /at least 8/);
  assert.equal(connected, false);
});

test("admin provisioning upserts a normalized administrator with only a password hash", async () => {
  let calls, disconnected = false, printed = "";
  const originalLog = console.log;
  console.log = (...values) => { printed = values.join(" "); };
  try {
    await seedAdmin({
      env: { ADMIN_EMAIL: "  Admin@Example.Test ", ADMIN_PASSWORD: "safe-seed-password" },
      connect: async () => {},
      disconnect: async () => { disconnected = true; },
      hash: async password => `hash:${password}`,
      UserModel: { async findOneAndUpdate(...args) { calls = args; return { email: "admin@example.test" }; } }
    });
  } finally {
    console.log = originalLog;
  }

  const [filter, update, options] = calls;
  assert.deepEqual(filter, { email: "admin@example.test" });
  assert.deepEqual(update.$set, { email: "admin@example.test", passwordHash: "hash:safe-seed-password", role: "admin" });
  assert.equal("password" in update.$set, false);
  assert.equal(options.upsert, true);
  assert.equal(options.runValidators, true);
  assert.equal(disconnected, true);
  assert.equal(printed, "Admin account provisioned: admin@example.test");
});
