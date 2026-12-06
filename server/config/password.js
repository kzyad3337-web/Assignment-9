import bcrypt from "bcrypt";

export const PASSWORD_HASH_COST = 12;

export function validatePassword(password) {
  if (typeof password !== "string") {
    throw new TypeError("Password must be a string.");
  }

  if ([...password].length < 8) {
    throw new TypeError("Password must be at least 8 characters.");
  }

  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new TypeError("Password must not exceed 72 bytes.");
  }
}

export async function hashPassword(password) {
  validatePassword(password);
  return bcrypt.hash(password, PASSWORD_HASH_COST);
}

export async function verifyPassword(password, passwordHash) {
  if (typeof password !== "string" || Buffer.byteLength(password, "utf8") > 72) {
    return false;
  }

  return bcrypt.compare(password, passwordHash);
}
