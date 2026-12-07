import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { connectDB } from "./config/database.js";
import { getDummyPasswordHash, hashPassword, validatePassword, verifyPassword } from "./config/password.js";
import { getJwtConfig, signToken } from "./config/jwt.js";
import { requestLogger, requireAuth, requireRole, validateId } from "./middleware/auth.js";
import Author from "./models/Author.js";
import Book from "./models/Book.js";
import User from "./models/User.js";

const app = express();
const PORT = process.env.PORT || 3000;
const genres = ["fiction", "non-fiction", "science", "history", "fantasy", "other"];
const bookFields = ["title", "author", "year", "genre", "read", "rating", "tags"];
const authorFields = ["name", "born"];

app.use(requestLogger);
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173", exposedHeaders: ["X-Total-Count"] }));
app.use(express.json());

app.post("/api/auth/register", async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "Request body must be a JSON object." });
    }

    const { email, password } = req.body;
    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "Email and password must be strings." });
    }

    try {
      validatePassword(password);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const user = new User({ email, passwordHash: "pending-hash" });
    const errors = await documentValidationErrors(user);
    if (errors.length) return validationError(res, errors);

    user.passwordHash = await hashPassword(password);
    await user.save();
    res.status(201).json(user);
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "Request body must be a JSON object." });
    }

    const { email, password } = req.body;
    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "Email and password must be strings." });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");
    if (!user) {
      await verifyPassword(password, await getDummyPasswordHash());
      return sendLoginUnauthorized(res);
    }

    if (!await verifyPassword(password, user.passwordHash)) {
      return sendLoginUnauthorized(res);
    }

    const token = signToken(user);
    const safeUser = user.toJSON();
    res.json({ token, user: safeUser });
  } catch (error) {
    next(error);
  }
});

app.get("/api/me", requireAuth, (req, res) => res.json(req.user));

app.get("/api/authors", requireAuth, async (req, res, next) => {
  try {
    res.json(await Author.find().sort({ name: 1 }));
  } catch (error) {
    next(error);
  }
});

app.get("/api/authors/:id", requireAuth, validateId("author"), async (req, res, next) => {
  try {
    const author = await Author.findById(req.params.id);
    if (!author) return res.status(404).json({ error: "Author not found" });
    res.json(author);
  } catch (error) {
    next(error);
  }
});

app.post("/api/authors", requireAuth, async (req, res, next) => {
  try {
    const shape = validatePayloadShape(req.body, authorFields);
    if (!shape.valid) return validationError(res, shape.errors);
    const author = new Author(req.body);
    const errors = await documentValidationErrors(author);
    if (errors.length) return validationError(res, errors);
    await author.save();
    res.location(`/api/authors/${author.id}`).status(201).json(author);
  } catch (error) {
    next(error);
  }
});

app.patch("/api/authors/:id", requireAuth, validateId("author"), requireRole("admin"), updateAuthor);
app.put("/api/authors/:id", requireAuth, validateId("author"), requireRole("admin"), updateAuthor);

app.delete("/api/authors/:id", requireAuth, validateId("author"), requireRole("admin"), async (req, res, next) => {
  try {
    const author = await Author.findById(req.params.id);
    if (!author) return res.status(404).json({ error: "Author not found" });
    if (await Book.exists({ author: author._id })) {
      return res.status(409).json({ error: "Cannot delete an author who has books" });
    }

    await author.deleteOne();
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/", (req, res) => res.json({ message: "Reading List API is running" }));

function validId(id) { return mongoose.isObjectIdOrHexString(id); }
function invalidId(res, type = "book") { return res.status(400).json({ error: `Invalid ${type} ID` }); }
function validationError(res, errors) { return res.status(400).json({ error: "Validation failed", details: errors }); }
function sendLoginUnauthorized(res) {
  return res.set("WWW-Authenticate", "Bearer").status(401).json({ error: "Invalid email or password" });
}
function escapedRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function validatePayloadShape(body, allowedFields, partial = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { valid: false, errors: ["Request body must be a JSON object."] };
  const errors = partial && !Object.keys(body).some(field => allowedFields.includes(field))
    ? ["At least one recognized field is required."]
    : [];
  return { valid: errors.length === 0, errors };
}
async function documentValidationErrors(document) {
  try { await document.validate(); return []; }
  catch (error) {
    if (error.name !== "ValidationError") throw error;
    return Object.values(error.errors).map(item => item.message);
  }
}
async function updateAuthor(req, res, next) {
  try {
    const author = await Author.findById(req.params.id);
    if (!author) return res.status(404).json({ error: "Author not found" });
    const shape = validatePayloadShape(req.body, authorFields, true);
    if (!shape.valid) return validationError(res, shape.errors);
    author.set(req.body);
    const errors = await documentValidationErrors(author);
    if (errors.length) return validationError(res, errors);
    await author.save();
    res.json(author);
  } catch (error) {
    next(error);
  }
}

app.use("/api/books", requireAuth);

app.get("/api/books", async (req, res, next) => {
  try {
    const allowed = ["genre", "read", "author", "tag", "q", "sort", "order", "limit", "page"];
    const unknown = Object.keys(req.query).find(key => !allowed.includes(key));
    if (unknown) return res.status(400).json({ error: `Unknown query parameter: ${unknown}` });
    for (const [key, value] of Object.entries(req.query)) if (Array.isArray(value)) return res.status(400).json({ error: `Duplicate query parameter: ${key}` });
    const { genre, read, author, q, tag, sort = "createdAt", order = "asc", limit = "10", page = "1" } = req.query;
    if (genre && !genres.includes(genre)) return res.status(400).json({ error: "Invalid genre" });
    if (read !== undefined && !["true", "false"].includes(read)) return res.status(400).json({ error: "Read must be true or false" });
    if (!(["title", "year", "rating", "createdAt"].includes(sort))) return res.status(400).json({ error: "Invalid sort field" });
    if (!["asc", "desc"].includes(order)) return res.status(400).json({ error: "Order must be asc or desc" });
    const pageNumber = Number(page), limitNumber = Number(limit);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) return res.status(400).json({ error: "Page must be a positive integer" });
    if (!Number.isInteger(limitNumber) || limitNumber < 1 || limitNumber > 50) return res.status(400).json({ error: "Limit must be between 1 and 50" });
    const filter = { owner: req.user._id };
    if (genre) filter.genre = genre;
    if (read !== undefined) filter.read = read === "true";
    if (author) {
      if (!validId(author)) return res.status(400).json({ error: "Invalid author ID" });
      filter.author = author;
    }
    if (tag) filter.tags = tag.trim().toLowerCase();
    if (q?.trim()) filter.title = { $regex: escapedRegex(q.trim()), $options: "i" };
    const totalBooks = await Book.countDocuments(filter);
    let books;
    books = await Book.find(filter).populate("author", "name born")
      .sort({ [sort]: order === "asc" ? 1 : -1, _id: 1 })
      .skip((pageNumber - 1) * limitNumber).limit(limitNumber);
    res.set("X-Total-Count", String(totalBooks));
    res.json(books);
  } catch (error) { next(error); }
});

app.get("/api/books/:id", validateId("book"), async (req, res, next) => {
  try {
    const book = await Book.findOne({ _id: req.params.id, owner: req.user._id }).populate("author", "name born");
    if (!book) return res.status(404).json({ error: "Book not found" });
    res.json(book);
  } catch (error) { next(error); }
});

app.post("/api/books", async (req, res, next) => {
  try {
    const result = validatePayloadShape(req.body, bookFields);
    if (!result.valid) return validationError(res, result.errors);
    const book = new Book({ ...req.body, owner: req.user._id });
    const errors = await documentValidationErrors(book);
    if (errors.length) return validationError(res, errors);
    if (!await Author.exists({ _id: book.author })) return res.status(404).json({ error: "Author not found" });
    await book.save();
    res.location(`/api/books/${book.id}`).status(201).json(await book.populate("author", "name born"));
  } catch (error) { next(error); }
});

app.put("/api/books/:id", validateId("book"), async (req, res, next) => {
  try {
    const book = await Book.findOne({ _id: req.params.id, owner: req.user._id });
    if (!book) return res.status(404).json({ error: "Book not found" });
    const result = validatePayloadShape(req.body, bookFields);
    if (!result.valid) return validationError(res, result.errors);
    const replacement = new Book({ ...req.body, owner: req.user._id });
    const errors = await documentValidationErrors(replacement);
    if (errors.length) return validationError(res, errors);
    if (!await Author.exists({ _id: replacement.author })) return res.status(404).json({ error: "Author not found" });
    book.set({
      title: replacement.title,
      author: replacement.author,
      year: replacement.year,
      genre: replacement.genre,
      read: replacement.read,
      rating: replacement.rating,
      tags: replacement.tags
    });
    await book.save();
    res.json(await book.populate("author", "name born"));
  } catch (error) { next(error); }
});

app.patch("/api/books/:id", validateId("book"), async (req, res, next) => {
  try {
    const result = validatePayloadShape(req.body, bookFields, true);
    if (!result.valid) return validationError(res, result.errors);
    const current = await Book.findOne({ _id: req.params.id, owner: req.user._id });
    if (!current) return res.status(404).json({ error: "Book not found" });
    if (req.body.author !== undefined && !validId(req.body.author)) return invalidId(res, "author");
    if (req.body.author !== undefined && !await Author.exists({ _id: req.body.author })) return res.status(404).json({ error: "Author not found" });
    const changes = { ...req.body };
    delete changes.owner;
    const candidate = new Book({ ...current.toObject({ transform: false, virtuals: false }), ...changes, owner: req.user._id });
    const errors = await documentValidationErrors(candidate);
    if (errors.length) return validationError(res, errors);
    Object.assign(current, changes);
    await current.save();
    res.json(await current.populate("author", "name born"));
  } catch (error) { next(error); }
});

app.delete("/api/books/:id", validateId("book"), async (req, res, next) => {
  try {
    const book = await Book.findOneAndDelete({ _id: req.params.id, owner: req.user._id });
    if (!book) return res.status(404).json({ error: "Book not found" });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get("/api/tags", requireAuth, async (req, res, next) => {
  try {
    const tags = await Book.aggregate([{ $match: { owner: req.user._id } }, { $unwind: "$tags" }, { $group: { _id: "$tags", count: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $project: { _id: 0, name: "$_id", count: 1 } }]);
    res.json(tags);
  } catch (error) { next(error); }
});

app.get("/api/stats", requireAuth, async (req, res, next) => {
  try {
    const ownerFilter = { owner: req.user._id };
    const [total, read, rated] = await Promise.all([Book.countDocuments(ownerFilter), Book.countDocuments({ ...ownerFilter, read: true }), Book.aggregate([{ $match: { ...ownerFilter, rating: { $type: "number" } } }, { $group: { _id: null, average: { $avg: "$rating" } } }])]);
    const grouped = await Book.aggregate([{ $match: ownerFilter }, { $group: { _id: "$genre", count: { $sum: 1 } } }]);
    res.json({ total, read, unread: total - read, averageRating: rated[0]?.average == null ? null : Number(rated[0].average.toFixed(2)), byGenre: Object.fromEntries(grouped.map(item => [item._id, item.count])) });
  } catch (error) { next(error); }
});

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400) return res.status(400).json({ error: "Invalid JSON format" });
  if (err.code === 11000) return res.status(409).json({ error: "A record with these details already exists" });
  if (err.name === "ValidationError" || err.name === "CastError") return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

export function validateStartupConfig(env = process.env) {
  return getJwtConfig(env);
}

async function startServer() {
  validateStartupConfig();
  await getDummyPasswordHash();
  await connectDB();
  await Promise.all([Author.init(), Book.init(), User.init()]);
  const bookIndexes = await Book.collection.indexes();
  const legacyUniqueIndex = bookIndexes.find(index => (
    index.unique
    && index.key.owner === undefined
    && index.key.title === 1
    && index.key.author === 1
  ));
  if (legacyUniqueIndex) await Book.collection.dropIndex(legacyUniqueIndex.name);
  app.listen(PORT, () => console.log(`Server is running on http://localhost:${PORT}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch(error => { console.error("Server startup failed:", error); process.exit(1); });
}

export default app;
