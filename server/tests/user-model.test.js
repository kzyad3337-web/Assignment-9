import test from "node:test";
import assert from "node:assert/strict";
import User from "../models/User.js";

test("normalizes email, defaults the role, and ignores unknown fields", async () => {
  const user = new User({
    email: "  Reader@Example.com ",
    passwordHash: "stored-hash",
    unexpected: "ignored"
  });

  await user.validate();

  assert.equal(user.email, "reader@example.com");
  assert.equal(user.role, "user");
  assert.equal(user.unexpected, undefined);
});

test("requires an email and password hash", async () => {
  const user = new User();

  await assert.rejects(user.validate(), error => {
    assert.equal(error.name, "ValidationError");
    assert.ok(error.errors.email);
    assert.ok(error.errors.passwordHash);
    return true;
  });
});

test("rejects implausible email addresses", async () => {
  const user = new User({ email: "not-an-email", passwordHash: "stored-hash" });

  await assert.rejects(user.validate(), error => {
    assert.equal(error.name, "ValidationError");
    assert.ok(error.errors.email);
    return true;
  });
});

test("allows only user and admin roles", async () => {
  const user = new User({
    email: "reader@example.com",
    passwordHash: "stored-hash",
    role: "superadmin"
  });

  await assert.rejects(user.validate(), error => {
    assert.equal(error.name, "ValidationError");
    assert.ok(error.errors.role);
    return true;
  });
});

test("defines a unique email index", () => {
  assert.ok(User.schema.indexes().some(([keys, options]) => (
    keys.email === 1 && options.unique === true
  )));
});

test("keeps passwordHash out of queries by default and JSON output", async () => {
  assert.equal(User.schema.path("passwordHash").options.select, false);

  const user = new User({ email: "reader@example.com", passwordHash: "stored-hash" });
  await user.validate();
  const json = user.toJSON();

  assert.equal("passwordHash" in json, false);
  assert.equal("_id" in json, false);
  assert.equal("__v" in json, false);
  assert.equal(json.id, user._id.toString());
});

test("enables Mongoose timestamps", () => {
  assert.equal(User.schema.options.timestamps, true);
});
