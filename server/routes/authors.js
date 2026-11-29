
import express from "express";
import mongoose from "mongoose";
import Author from "../models/Author.js";
import Book from "../models/Book.js";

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
    if (!mongoose.isValidObjectId(req.params.id)) {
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
    const { name, born } = req.body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "Valid name is required" });
    }

    const author = await Author.create({ name: name.trim(), born });

    res.status(201).json(author);
  } catch (error) {
    next(error);
  }
});

// PUT author
router.put("/:id", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid author ID" });
    }

    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).some(key => !["name", "born"].includes(key))) {
      return res.status(400).json({ error: "Only name and born fields are accepted" });
    }
    if (req.body.name !== undefined && (typeof req.body.name !== "string" || !req.body.name.trim())) {
      return res.status(400).json({ error: "Valid name is required" });
    }
    const author = await Author.findByIdAndUpdate(
      req.params.id,
      { ...req.body, ...(req.body.name ? { name: req.body.name.trim() } : {}) },
      { returnDocument: "after", runValidators: true }
    );

    if (!author) {
      return res.status(404).json({ error: "Author not found" });
    }

    res.json(author);
  } catch (error) {
    next(error);
  }
});

// DELETE author
router.delete("/:id", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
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

    res.status(200).json({ message: "Author deleted" });
  } catch (error) {
    next(error);
  }
});

export default router;
