
import mongoose from "mongoose";
import { connectDB } from "./config/database.js";
import Author from "./models/Author.js";
import Book from "./models/Book.js";

async function seed() {
  try {
    await connectDB();

    await Book.deleteMany({});
    await Author.deleteMany({});

    const authors = await Author.insertMany([
      { name: "F. Scott Fitzgerald", born: 1896 },
      { name: "Stephen Hawking", born: 1942 },
      { name: "J.R.R. Tolkien", born: 1892 },
      { name: "Yuval Noah Harari", born: 1976 }
    ]);

    const authorMap = Object.fromEntries(
      authors.map(author => [author.name, author._id])
    );

    const books = [
      {
        title: "The Great Gatsby",
        author: authorMap["F. Scott Fitzgerald"],
        year: 1925,
        genre: "fiction",
        read: true,
        rating: 5,
        tags: ["classic", "american"]
      },
      {
        title: "Tender Is the Night",
        author: authorMap["F. Scott Fitzgerald"],
        year: 1934,
        genre: "fiction",
        read: true,
        rating: 4,
        tags: ["classic"]
      },
      {
        title: "A Brief History of Time",
        author: authorMap["Stephen Hawking"],
        year: 1988,
        genre: "science",
        read: true,
        rating: 5,
        tags: ["physics", "space"]
      },
      {
        title: "The Universe in a Nutshell",
        author: authorMap["Stephen Hawking"],
        year: 2001,
        genre: "science",
        read: false,
        rating: null,
        tags: ["science"]
      },
      {
        title: "The Hobbit",
        author: authorMap["J.R.R. Tolkien"],
        year: 1937,
        genre: "fantasy",
        read: false,
        rating: null,
        tags: ["adventure", "fantasy"]
      },
      {
        title: "The Lord of the Rings",
        author: authorMap["J.R.R. Tolkien"],
        year: 1954,
        genre: "fantasy",
        read: true,
        rating: 5,
        tags: ["fantasy", "adventure"]
      },
      {
        title: "Sapiens",
        author: authorMap["Yuval Noah Harari"],
        year: 2011,
        genre: "non-fiction",
        read: true,
        rating: 4,
        tags: ["history", "humanity"]
      },
      {
        title: "Homo Deus",
        author: authorMap["Yuval Noah Harari"],
        year: 2015,
        genre: "non-fiction",
        read: false,
        rating: null,
        tags: ["future", "technology"]
      }
    ];

    await Book.insertMany(books);

    console.log("Seed completed successfully");
    console.log("Authors:", authors.length);
    console.log("Books:", books.length);
  } catch (error) {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

await seed();
