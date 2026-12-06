import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { connectDB } from "./config/database.js";
import { getDummyPasswordHash, hashPassword, validatePassword, verifyPassword } from "./config/password.js";
import { signToken, verifyToken } from "./config/jwt.js";
import authorsRouter from "./routes/authors.js";
import Author from "./models/Author.js";
import Book from "./models/Book.js";
import User from "./models/User.js";

const app = express();
const PORT = process.env.PORT || 3000;
const genres = ["fiction", "non-fiction", "science", "history", "fantasy", "other"];
const bookFields = ["title", "author", "year", "genre", "read", "rating", "tags"];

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

app.get("/api/me", async (req, res, next) => {
  const match = /^Bearer\s+(.+)$/i.exec(req.get("Authorization") || "");
  if (!match) return sendAuthenticationRequired(res);

  let claims;
  try {
    claims = verifyToken(match[1]);
  } catch (error) {
    if (["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error.name)) {
      return sendAuthenticationRequired(res);
    }
    return next(error);
  }

  if (!claims || typeof claims !== "object" || typeof claims.sub !== "string" || !["user", "admin"].includes(claims.role)) {
    return sendAuthenticationRequired(res);
  }

  try {
    const user = await User.findById(claims.sub);
    if (!user) return sendAuthenticationRequired(res);
    res.json(user);
  } catch (error) {
    if (error.name === "CastError") return sendAuthenticationRequired(res);
    next(error);
  }
});

app.use("/api/authors", authorsRouter);
app.get("/", (req, res) => res.json({ message: "Reading List API is running" }));

function validId(id) { return mongoose.isObjectIdOrHexString(id); }
function invalidId(res, type = "book") { return res.status(400).json({ error: `Invalid ${type} ID` }); }
function validationError(res, errors) { return res.status(400).json({ error: "Validation failed", details: errors }); }
function sendAuthenticationRequired(res) {
  return res.set("WWW-Authenticate", "Bearer").status(401).json({ error: "Authentication required" });
}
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
    const filter = {};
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

app.get("/api/books/:id", async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return invalidId(res);
    const book = await Book.findById(req.params.id).populate("author", "name born");
    if (!book) return res.status(404).json({ error: "Book not found" });
    res.json(book);
  } catch (error) { next(error); }
});

app.post("/api/books", async (req, res, next) => {
  try {
    const result = validatePayloadShape(req.body, bookFields);
    if (!result.valid) return validationError(res, result.errors);
    const book = new Book(req.body);
    const errors = await documentValidationErrors(book);
    if (errors.length) return validationError(res, errors);
    if (!await Author.exists({ _id: book.author })) return res.status(404).json({ error: "Author not found" });
    await book.save();
    res.location(`/api/books/${book.id}`).status(201).json(await book.populate("author", "name born"));
  } catch (error) { next(error); }
});

app.put("/api/books/:id", async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return invalidId(res);
    const book = await Book.findById(req.params.id);
    if (!book) return res.status(404).json({ error: "Book not found" });
    const result = validatePayloadShape(req.body, bookFields);
    if (!result.valid) return validationError(res, result.errors);
    const replacement = new Book(req.body);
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

app.patch("/api/books/:id", async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return invalidId(res);
    const result = validatePayloadShape(req.body, bookFields, true);
    if (!result.valid) return validationError(res, result.errors);
    const current = await Book.findById(req.params.id);
    if (!current) return res.status(404).json({ error: "Book not found" });
    if (req.body.author !== undefined && !validId(req.body.author)) return invalidId(res, "author");
    if (req.body.author !== undefined && !await Author.exists({ _id: req.body.author })) return res.status(404).json({ error: "Author not found" });
    const candidate = new Book({ ...current.toObject({ transform: false, virtuals: false }), ...req.body });
    const errors = await documentValidationErrors(candidate);
    if (errors.length) return validationError(res, errors);
    Object.assign(current, req.body);
    await current.save();
    res.json(await current.populate("author", "name born"));
  } catch (error) { next(error); }
});

app.delete("/api/books/:id", async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return invalidId(res);
    const book = await Book.findByIdAndDelete(req.params.id);
    if (!book) return res.status(404).json({ error: "Book not found" });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.get("/api/tags", async (req, res, next) => {
  try {
    const tags = await Book.aggregate([{ $unwind: "$tags" }, { $group: { _id: "$tags", count: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $project: { _id: 0, name: "$_id", count: 1 } }]);
    res.json(tags);
  } catch (error) { next(error); }
});

app.get("/api/stats", async (req, res, next) => {
  try {
    const [total, read, rated] = await Promise.all([Book.countDocuments(), Book.countDocuments({ read: true }), Book.aggregate([{ $match: { rating: { $type: "number" } } }, { $group: { _id: null, average: { $avg: "$rating" } } }])]);
    const grouped = await Book.aggregate([{ $group: { _id: "$genre", count: { $sum: 1 } } }]);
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

async function startServer() {
  await getDummyPasswordHash();
  await connectDB();
  await Promise.all([Author.init(), Book.init(), User.init()]);
  app.listen(PORT, () => console.log(`Server is running on http://localhost:${PORT}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch(error => { console.error("Server startup failed:", error); process.exit(1); });
}

export default app;
