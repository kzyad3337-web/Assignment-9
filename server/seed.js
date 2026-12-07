import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { connectDB } from "./config/database.js";
import { hashPassword, validatePassword } from "./config/password.js";
import Author from "./models/Author.js";
import Book from "./models/Book.js";
import User from "./models/User.js";

const seedUsers = [
  { email: "reader.one@example.test", role: "user" },
  { email: "reader.two@example.test", role: "user" }
];

const seedAuthors = [
  { name: "F. Scott Fitzgerald", born: 1896 },
  { name: "Stephen Hawking", born: 1942 },
  { name: "J.R.R. Tolkien", born: 1892 },
  { name: "Yuval Noah Harari", born: 1976 }
];

const seedBooks = [
  { owner: "reader.one@example.test", title: "The Great Gatsby", author: "F. Scott Fitzgerald", year: 1925, genre: "fiction", read: true, rating: 5, tags: ["classic", "american"] },
  { owner: "reader.one@example.test", title: "A Brief History of Time", author: "Stephen Hawking", year: 1988, genre: "science", read: true, rating: 5, tags: ["physics", "space"] },
  { owner: "reader.one@example.test", title: "The Hobbit", author: "J.R.R. Tolkien", year: 1937, genre: "fantasy", read: false, rating: null, tags: ["adventure", "fantasy"] },
  { owner: "reader.one@example.test", title: "Sapiens", author: "Yuval Noah Harari", year: 2011, genre: "non-fiction", read: true, rating: 4, tags: ["history", "humanity"] },
  { owner: "reader.two@example.test", title: "Tender Is the Night", author: "F. Scott Fitzgerald", year: 1934, genre: "fiction", read: true, rating: 4, tags: ["classic"] },
  { owner: "reader.two@example.test", title: "The Universe in a Nutshell", author: "Stephen Hawking", year: 2001, genre: "science", read: false, rating: null, tags: ["science"] },
  { owner: "reader.two@example.test", title: "The Lord of the Rings", author: "J.R.R. Tolkien", year: 1954, genre: "fantasy", read: true, rating: 5, tags: ["fantasy", "adventure"] },
  { owner: "reader.two@example.test", title: "Homo Deus", author: "Yuval Noah Harari", year: 2015, genre: "non-fiction", read: false, rating: null, tags: ["future", "technology"] }
];

export async function seed({
  env = process.env,
  connect = connectDB,
  disconnect = () => mongoose.disconnect(),
  hash = hashPassword,
  UserModel = User,
  AuthorModel = Author,
  BookModel = Book
} = {}) {
  const seedPassword = env.SEED_PASSWORD;
  const adminEmail = env.ADMIN_EMAIL;
  const adminPassword = env.ADMIN_PASSWORD;
  if (typeof seedPassword !== "string") throw new Error("SEED_PASSWORD must be set before running the seed.");
  if (typeof adminEmail !== "string" || !adminEmail.trim()) throw new Error("ADMIN_EMAIL must be set before running the seed.");
  if (typeof adminPassword !== "string") throw new Error("ADMIN_PASSWORD must be set before running the seed.");
  validatePassword(seedPassword);
  validatePassword(adminPassword);

  await connect();
  try {
    await Promise.all([
      BookModel.deleteMany({}),
      AuthorModel.deleteMany({}),
      UserModel.deleteMany({})
    ]);

    const seedPasswordHash = await hash(seedPassword);
    const adminPasswordHash = await hash(adminPassword);
    const users = new Map();
    for (const user of seedUsers) {
      const savedUser = await UserModel.create({ ...user, passwordHash: seedPasswordHash });
      users.set(user.email, savedUser._id);
    }
    await UserModel.create({
      email: adminEmail.trim().toLowerCase(),
      passwordHash: adminPasswordHash,
      role: "admin"
    });

    const authors = new Map();
    for (const author of seedAuthors) {
      const savedAuthor = await AuthorModel.create(author);
      authors.set(author.name, savedAuthor._id);
    }

    for (const book of seedBooks) {
      await BookModel.create({
        ...book,
        owner: users.get(book.owner),
        author: authors.get(book.author)
      });
    }

    console.log("Seed completed successfully");
    console.log("Users: 2, Admins: 1, Authors:", seedAuthors.length, "Books:", seedBooks.length);
  } finally {
    await disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seed().catch(error => {
    console.error("Seed failed:", error.message);
    process.exitCode = 1;
  });
}
