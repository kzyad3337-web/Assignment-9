
import mongoose from "mongoose";
import { connectDB } from "./config/database.js";
import Author from "./models/Author.js";
import Book from "./models/Book.js";

try {
  await connectDB();

  console.log("Author model:", Author.modelName);
  console.log("Book model:", Book.modelName);

  const book = new Book({
    title: "The Hobbit",
    author: new mongoose.Types.ObjectId(),
    owner: new mongoose.Types.ObjectId(),
    year: 1937,
    genre: "fantasy",
    read: false,
    rating: null
  });

  await book.validate();

  console.log("Book schema validation passed");
} catch (error) {
  console.error("Test failed:", error.message);
} finally {
  await mongoose.disconnect();
}
