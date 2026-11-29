
import mongoose from "mongoose";
import { transformDocument } from "./transform.js";

const authorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100
    },
    born: {
      type: Number,
      min: 1000,
      max: new Date().getFullYear(),
      validate: { validator: Number.isInteger, message: "Birth year must be an integer." }
    }
  },
  {
    timestamps: true,
    toJSON: { transform: transformDocument },
    toObject: { transform: transformDocument }
  }
);

authorSchema.index(
  { name: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } }
);

const Author = mongoose.model("Author", authorSchema);

export default Author;
