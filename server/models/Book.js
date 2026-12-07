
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
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    year: {
      type: Number,
      required: true,
      min: 1000,
      max: new Date().getFullYear(),
      validate: { validator: Number.isInteger, message: "Year must be an integer." }
    },
    genre: {
      type: String,
      default: "other",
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
      validate: [
        {
          validator: value => value === null || Number.isInteger(value),
          message: "Rating must be an integer."
        },
        {
          validator(value) { return this.read || value === null; },
          message: "Unread books cannot have a rating."
        }
      ]
    },
    tags: {
      type: [{ type: String, trim: true, lowercase: true, minlength: 1, maxlength: 20 }],
      default: [],
      validate: { validator: tags => tags.length <= 5, message: "A book can have at most 5 tags." }
    }
  },
  {
    timestamps: true,
    toJSON: { transform: transformDocument },
    toObject: { transform: transformDocument }
  }
);

bookSchema.index(
  { owner: 1, title: 1, author: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } }
);

const Book = mongoose.model("Book", bookSchema);

export default Book;
