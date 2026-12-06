import jwt from "jsonwebtoken";

export const DEFAULT_TOKEN_EXPIRY = "1h";

export function getJwtConfig(env = process.env) {
  const secret = env.JWT_SECRET;
  if (typeof secret !== "string" || [...secret].length < 32) {
    throw new Error("JWT_SECRET must be set and contain at least 32 characters.");
  }

  return {
    secret,
    expiresIn: env.JWT_EXPIRES_IN || DEFAULT_TOKEN_EXPIRY
  };
}

export function signToken(user, env = process.env) {
  const { secret, expiresIn } = getJwtConfig(env);
  const userId = user?.id ?? user?._id;

  if (userId == null || !["user", "admin"].includes(user.role)) {
    throw new TypeError("A valid user ID and role are required to sign a token.");
  }

  return jwt.sign(
    { role: user.role },
    secret,
    {
      algorithm: "HS256",
      subject: String(userId),
      expiresIn
    }
  );
}

export function verifyToken(token, env = process.env) {
  const { secret } = getJwtConfig(env);
  return jwt.verify(token, secret, { algorithms: ["HS256"] });
}
