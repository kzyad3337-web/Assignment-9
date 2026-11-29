
import mongoose from "mongoose";
import { connectDB } from "./config/database.js";
import Book from "./models/Book.js";
import Author from "./models/Author.js";
try {
  await connectDB();

  const books = await Book.find().populate("author");

  console.log(JSON.stringify(books, null, 2));

  console.log("Populate test passed");
} catch (error) {
  console.error("Test failed:", error.message);
} finally {
  await mongoose.disconnect();
}
