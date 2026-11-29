
import express from "express";
import mongoose from "mongoose";
import Author from "../models/Author.js";
import Book from "../models/Book.js";

const authorFields = ["name", "born"];
const sendValidationError = (res, details) => res.status(400).json({ error: "Validation failed", details });
function validatePayloadShape(body, partial = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { valid: false, errors: ["Request body must be a JSON object."] };
  const errors = Object.keys(body).filter(field => !authorFields.includes(field)).map(field => `Unknown field: ${field}.`);
  if (partial && Object.keys(body).length === 0) errors.push("At least one field is required.");
  return { valid: errors.length === 0, errors };
}
async function documentValidationErrors(document) {
  try { await document.validate(); return []; }
  catch (error) {
    if (error.name !== "ValidationError") throw error;
    return Object.values(error.errors).map(item => item.message);
  }
}

const router = express.Router();

// GET all authors
router.get("/", async (req, res, next) => {
  try {
    const authors = await Author.find().sort({ name: 1 });
    res.json(authors);
  } catch (error) {
    next(error);
  }
});

// GET author by ID
router.get("/:id", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ error: "Invalid author ID" });
    }

    const author = await Author.findById(req.params.id);

    if (!author) {
      return res.status(404).json({ error: "Author not found" });
    }

    res.json(author);
  } catch (error) {
    next(error);
  }
});

// POST author
router.post("/", async (req, res, next) => {
  try {
    const shape = validatePayloadShape(req.body);
    if (!shape.valid) return sendValidationError(res, shape.errors);
    const author = new Author(req.body);
    const errors = await documentValidationErrors(author);
    if (errors.length) return sendValidationError(res, errors);
    await author.save();
    res.location(`/api/authors/${author.id}`).status(201).json(author);
  } catch (error) {
    next(error);
  }
});

// PUT author
router.put("/:id", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ error: "Invalid author ID" });
    }

    const author = await Author.findById(req.params.id);
    if (!author) {
      return res.status(404).json({ error: "Author not found" });
    }
    const shape = validatePayloadShape(req.body, true);
    if (!shape.valid) return sendValidationError(res, shape.errors);
    author.set(req.body);
    const errors = await documentValidationErrors(author);
    if (errors.length) return sendValidationError(res, errors);
    await author.save();
    res.json(author);
  } catch (error) {
    next(error);
  }
});

// DELETE author
router.delete("/:id", async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ error: "Invalid author ID" });
    }

    const author = await Author.findById(req.params.id);

    if (!author) {
      return res.status(404).json({ error: "Author not found" });
    }

    const hasBooks = await Book.exists({ author: author._id });

    if (hasBooks) {
      return res.status(409).json({
        error: "Cannot delete an author who has books"
      });
    }

    await author.deleteOne();
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;
