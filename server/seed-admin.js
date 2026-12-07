import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import { connectDB } from "./config/database.js";
import { hashPassword, validatePassword } from "./config/password.js";
import User from "./models/User.js";

export async function seedAdmin({
  env = process.env,
  connect = connectDB,
  disconnect = () => mongoose.disconnect(),
  hash = hashPassword,
  UserModel = User
} = {}) {
  const email = env.ADMIN_EMAIL;
  const password = env.ADMIN_PASSWORD;
  if (typeof email !== "string" || !email.trim()) throw new Error("ADMIN_EMAIL must be set before provisioning an admin.");
  if (typeof password !== "string") throw new Error("ADMIN_PASSWORD must be set before provisioning an admin.");
  validatePassword(password);

  await connect();
  try {
    const passwordHash = await hash(password);
    const admin = await UserModel.findOneAndUpdate(
      { email: email.trim().toLowerCase() },
      { $set: { email: email.trim().toLowerCase(), passwordHash, role: "admin" } },
      { upsert: true, returnDocument: "after", runValidators: true, select: "email role" }
    );
    console.log("Admin account provisioned:", admin.email);
  } finally {
    await disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedAdmin().catch(error => {
    console.error("Admin provisioning failed:", error.message);
    process.exitCode = 1;
  });
}
