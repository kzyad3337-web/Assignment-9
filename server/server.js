import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { connectDB } from "./config/database.js";
import authorsRouter from "./routes/authors.js";
import Author from "./models/Author.js";
import Book from "./models/Book.js";
import { validateBookData } from "./validate.js";

const app = express();
const PORT = process.env.PORT || 3000;
const genres = ["fiction", "non-fiction", "science", "history", "fantasy", "other"];

app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
app.use(express.json());
app.use("/api/authors", authorsRouter);
app.get("/", (req, res) => res.json({ message: "Reading List API is running" }));

function validId(id) { return mongoose.isValidObjectId(id); }
function invalidId(res, type = "book") { return res.status(400).json({ error: `Invalid ${type} ID` }); }
function validationError(res, errors) { return res.status(400).json({ error: "Validation failed", details: errors }); }
function mapBookData(data) {
  return { ...data, author: data.author };
}

app.get("/api/books", async (req, res, next) => {
  try {
    const allowed = ["genre", "read", "q", "sort", "order", "limit", "page", "tag"];
    const unknown = Object.keys(req.query).find(key => !allowed.includes(key));
    if (unknown) return res.status(400).json({ error: `Unknown query parameter: ${unknown}` });
    for (const [key, value] of Object.entries(req.query)) if (Array.isArray(value)) return res.status(400).json({ error: `Duplicate query parameter: ${key}` });
    const { genre, read, q, tag, sort = "title", order = "asc", limit = "50", page = "1" } = req.query;
    if (genre && !genres.includes(genre)) return res.status(400).json({ error: "Invalid genre" });
    if (read !== undefined && !["true", "false"].includes(read)) return res.status(400).json({ error: "Read must be true or false" });
    if (!(["title", "author", "year", "rating"].includes(sort))) return res.status(400).json({ error: "Invalid sort field" });
    if (!["asc", "desc"].includes(order)) return res.status(400).json({ error: "Order must be asc or desc" });
    const pageNumber = Number(page), limitNumber = Number(limit);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) return res.status(400).json({ error: "Page must be a positive integer" });
    if (!Number.isInteger(limitNumber) || limitNumber < 1 || limitNumber > 50) return res.status(400).json({ error: "Limit must be between 1 and 50" });
    const filter = {};
    if (genre) filter.genre = genre;
    if (read !== undefined) filter.read = read === "true";
    if (tag) filter.tags = tag.trim().toLowerCase();
    if (q?.trim()) {
      const matching = await Author.find({ name: { $regex: q.trim(), $options: "i" } }).distinct("_id");
      filter.$or = [{ title: { $regex: q.trim(), $options: "i" } }, { author: { $in: matching } }];
    }
    const totalBooks = await Book.countDocuments(filter);
    let books;
    if (sort === "author") {
      books = await Book.find(filter).populate("author", "name born");
      books.sort((a, b) => {
        const authorOrder = (a.author?.name || "").localeCompare(b.author?.name || "");
        const titleOrder = a.title.localeCompare(b.title);
        return (authorOrder || titleOrder) * (order === "asc" ? 1 : -1);
      });
      books = books.slice((pageNumber - 1) * limitNumber, pageNumber * limitNumber);
    } else {
      books = await Book.find(filter).populate("author", "name born")
        .sort({ [sort]: order === "asc" ? 1 : -1 })
        .skip((pageNumber - 1) * limitNumber).limit(limitNumber);
    }
    res.json({ data: books, pagination: { totalBooks, totalPages: Math.ceil(totalBooks / limitNumber), currentPage: pageNumber, limit: limitNumber } });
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
    const result = validateBookData(req.body);
    if (!result.valid) return validationError(res, result.errors);
    if (!validId(result.data.author) || !await Author.exists({ _id: result.data.author })) return res.status(400).json({ error: "Valid author ID is required" });
    const book = await Book.create(mapBookData(result.data));
    res.status(201).json(await book.populate("author", "name born"));
  } catch (error) { next(error); }
});

app.put("/api/books/:id", async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return invalidId(res);
    const result = validateBookData(req.body);
    if (!result.valid) return validationError(res, result.errors);
    if (!validId(result.data.author) || !await Author.exists({ _id: result.data.author })) return res.status(400).json({ error: "Valid author ID is required" });
    const book = await Book.findByIdAndUpdate(req.params.id, result.data, { returnDocument: "after", runValidators: true }).populate("author", "name born");
    if (!book) return res.status(404).json({ error: "Book not found" });
    res.json(book);
  } catch (error) { next(error); }
});

app.patch("/api/books/:id", async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return invalidId(res);
    const result = validateBookData(req.body, true);
    if (!result.valid) return validationError(res, result.errors);
    if (result.data.author && (!validId(result.data.author) || !await Author.exists({ _id: result.data.author }))) return res.status(400).json({ error: "Valid author ID is required" });
    const current = await Book.findById(req.params.id);
    if (!current) return res.status(404).json({ error: "Book not found" });
    Object.assign(current, result.data);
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
    const [totalBooks, readBooks, rated] = await Promise.all([Book.countDocuments(), Book.countDocuments({ read: true }), Book.aggregate([{ $match: { rating: { $ne: null } } }, { $group: { _id: null, count: { $sum: 1 }, average: { $avg: "$rating" } } }])]);
    const grouped = await Book.aggregate([{ $group: { _id: "$genre", count: { $sum: 1 } } }]);
    res.json({ totalBooks, readBooks, unreadBooks: totalBooks - readBooks, ratedBooks: rated[0]?.count || 0, averageRating: rated[0] ? Number(rated[0].average.toFixed(2)) : null, booksByGenre: Object.fromEntries(grouped.map(item => [item._id, item.count])) });
  } catch (error) { next(error); }
});

app.use("/api", (req, res) => res.status(404).json({ error: "API endpoint not found" }));
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400) return res.status(400).json({ error: "Invalid JSON format" });
  if (err.code === 11000) return res.status(409).json({ error: "A record with these details already exists" });
  if (err.name === "ValidationError" || err.name === "CastError") return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

async function startServer() {
  await connectDB();
  await Promise.all([Author.init(), Book.init()]);
  app.listen(PORT, () => console.log(`Server is running on http://localhost:${PORT}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch(error => { console.error("Server startup failed:", error); process.exit(1); });
}

export default app;
