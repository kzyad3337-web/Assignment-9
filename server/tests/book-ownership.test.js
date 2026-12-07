import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import app from "../server.js";
import Book from "../models/Book.js";
import User from "../models/User.js";
import Author from "../models/Author.js";
import { signToken } from "../config/jwt.js";

const testSecret = "book-ownership-test-secret-with-more-than-32-chars";
const ownerId = new mongoose.Types.ObjectId();
const otherOwnerId = new mongoose.Types.ObjectId();
const authorId = new mongoose.Types.ObjectId();
const bookId = new mongoose.Types.ObjectId();
const owner = { _id: ownerId, id: ownerId.toString(), role: "user" };

let server;
let baseUrl;
let originalJwtSecret;
let originals;
let observedFilters;
let observedPipelines;
let savedBook;

before(async () => {
  originalJwtSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = testSecret;
  originals = {
    findById: User.findById,
    countDocuments: Book.countDocuments,
    find: Book.find,
    findOne: Book.findOne,
    findOneAndDelete: Book.findOneAndDelete,
    aggregate: Book.aggregate,
    save: Book.prototype.save,
    populate: Book.prototype.populate,
    authorExists: Author.exists
  };
  User.findById = async () => owner;
  resetBookStubs();

  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  User.findById = originals.findById;
  Book.countDocuments = originals.countDocuments;
  Book.find = originals.find;
  Book.findOne = originals.findOne;
  Book.findOneAndDelete = originals.findOneAndDelete;
  Book.aggregate = originals.aggregate;
  Book.prototype.save = originals.save;
  Book.prototype.populate = originals.populate;
  Author.exists = originals.authorExists;
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
  await new Promise(resolve => server?.close(resolve));
});

function resetBookStubs() {
  observedFilters = [];
  observedPipelines = [];
  savedBook = null;
  Book.countDocuments = async filter => {
    observedFilters.push(filter);
    return filter.read ? 1 : 2;
  };
  Book.find = filter => {
    observedFilters.push(filter);
    return {
      populate() { return this; },
      sort() { return this; },
      skip() { return this; },
      limit() { return Promise.resolve([]); }
    };
  };
  Book.findOne = filter => {
    observedFilters.push(filter);
    return {
      populate() { return this; },
      then(resolve, reject) { return Promise.resolve(null).then(resolve, reject); }
    };
  };
  Book.findOneAndDelete = async filter => {
    observedFilters.push(filter);
    return null;
  };
  Book.aggregate = async pipeline => {
    observedPipelines.push(pipeline);
    return [];
  };
  Book.prototype.save = async function saveStub() {
    savedBook = this;
    return this;
  };
  Book.prototype.populate = async function populateStub() { return this; };
  Author.exists = async () => true;
}

async function request(path, { method = "GET", body, authenticated = true } = {}) {
  const headers = {};
  if (authenticated) headers.Authorization = `Bearer ${signToken(owner)}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
}

function assertOwnerFilter(filter) {
  assert.equal(filter.owner.toString(), ownerId.toString());
}

test("requires authentication on the whole books path prefix", async () => {
  resetBookStubs();
  const response = await request("/api/books", { authenticated: false });

  assert.equal(response.status, 401);
  assert.equal(observedFilters.length, 0);
});

test("scopes book lists, counts, and single-book reads to the authenticated owner", async () => {
  resetBookStubs();
  const list = await request("/api/books?limit=2&page=1");
  assert.equal(list.status, 200);
  observedFilters.slice(0, 2).forEach(assertOwnerFilter);

  resetBookStubs();
  const single = await request(`/api/books/${bookId}`);
  assert.equal(single.status, 404);
  assertOwnerFilter(observedFilters[0]);
  assert.equal(observedFilters[0]._id.toString(), bookId.toString());
});

test("sets the authenticated owner on new books and ignores a submitted owner", async () => {
  resetBookStubs();
  const response = await request("/api/books", {
    method: "POST",
    body: {
      title: "Owner-scoped book",
      author: authorId.toString(),
      year: 2020,
      owner: otherOwnerId.toString()
    }
  });

  assert.equal(response.status, 201);
  assert.equal(savedBook.owner.toString(), ownerId.toString());
  assert.equal((await response.json()).owner.toString(), ownerId.toString());
});

test("scopes update and delete lookups so other users' books appear missing", async () => {
  resetBookStubs();
  const replacement = await request(`/api/books/${bookId}`, {
    method: "PUT",
    body: { title: "replacement", author: authorId.toString(), year: 2020, owner: otherOwnerId.toString() }
  });
  assert.equal(replacement.status, 404);
  assertOwnerFilter(observedFilters[0]);

  resetBookStubs();
  const patch = await request(`/api/books/${bookId}`, {
    method: "PATCH",
    body: { title: "updated", owner: otherOwnerId.toString() }
  });
  assert.equal(patch.status, 404);
  assertOwnerFilter(observedFilters[0]);

  resetBookStubs();
  const deleted = await request(`/api/books/${bookId}`, { method: "DELETE" });
  assert.equal(deleted.status, 404);
  assertOwnerFilter(observedFilters[0]);
});

test("does not allow PATCH to change an owned book's owner", async () => {
  resetBookStubs();
  const current = new Book({
    _id: bookId,
    title: "Before update",
    author: authorId,
    owner: ownerId,
    year: 2020
  });
  Book.findOne = filter => {
    observedFilters.push(filter);
    return Promise.resolve(current);
  };

  const response = await request(`/api/books/${bookId}`, {
    method: "PATCH",
    body: { title: "After update", owner: otherOwnerId.toString() }
  });

  assert.equal(response.status, 200);
  assert.equal(savedBook.owner.toString(), ownerId.toString());
  assert.equal(savedBook.title, "After update");
});

test("does not allow PUT to change an owned book's owner", async () => {
  resetBookStubs();
  const current = new Book({
    _id: bookId,
    title: "Before replacement",
    author: authorId,
    owner: ownerId,
    year: 2020
  });
  Book.findOne = filter => {
    observedFilters.push(filter);
    return Promise.resolve(current);
  };

  const response = await request(`/api/books/${bookId}`, {
    method: "PUT",
    body: { title: "After replacement", author: authorId.toString(), year: 2021, owner: otherOwnerId.toString() }
  });

  assert.equal(response.status, 200);
  assert.equal(savedBook.owner.toString(), ownerId.toString());
  assert.equal(savedBook.title, "After replacement");
});

test("scopes tags and statistics to the authenticated owner", async () => {
  resetBookStubs();
  const tags = await request("/api/tags");
  assert.equal(tags.status, 200);
  assert.equal(observedPipelines[0][0].$match.owner.toString(), ownerId.toString());

  resetBookStubs();
  const stats = await request("/api/stats");
  assert.equal(stats.status, 200);
  assert.ok(observedFilters.every(filter => filter.owner.toString() === ownerId.toString()));
  assert.ok(observedPipelines.every(pipeline => pipeline[0].$match.owner.toString() === ownerId.toString()));
});

test("requires an owner and scopes title-author uniqueness by owner", async () => {
  const book = new Book({ title: "No owner", author: authorId, year: 2020 });
  await assert.rejects(book.validate(), error => Boolean(error.errors.owner));
  assert.ok(Book.schema.indexes().some(([keys, options]) => (
    keys.owner === 1 && keys.title === 1 && keys.author === 1 && options.unique === true
  )));
});
