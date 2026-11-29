
import mongoose from "mongoose";
import { transformDocument } from "./transform.js";

const bookSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Author",
      required: true
    },
    year: {
      type: Number,
      required: true,
      min: 1000,
      max: new Date().getFullYear()
    },
    genre: {
      type: String,
      required: true,
      enum: [
        "fiction",
        "non-fiction",
        "science",
        "history",
        "fantasy",
        "other"
      ]
    },
    read: {
      type: Boolean,
      default: false
    },
    rating: {
      type: Number,
      default: null,
      min: 1,
      max: 5,
      validate: {
        validator(value) {
          return this.read || value === null;
        },
        message: "Unread books cannot have a rating."
      }
    },
    tags: {
      type: [String],
      default: []
    }
  },
  {
    timestamps: true,
    toJSON: { transform: transformDocument },
    toObject: { transform: transformDocument }
  }
);

bookSchema.index(
  { title: 1, author: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } }
);

const Book = mongoose.model("Book", bookSchema);

export default Book;
