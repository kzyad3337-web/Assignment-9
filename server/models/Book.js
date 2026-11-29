
import mongoose from "mongoose";

const bookSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, "Book title is required"],
      trim: true,
      minlength: 1,
      maxlength: 100
    },

    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Author",
      required: [true, "Book author is required"]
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
      max: 5
    }
  },
  {
    timestamps: true
  }
);

const Book = mongoose.model("Book", bookSchema);

export default Book;
