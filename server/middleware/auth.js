import mongoose from "mongoose";
import { verifyToken } from "../config/jwt.js";
import User from "../models/User.js";

function sendAuthenticationRequired(res) {
  return res.set("WWW-Authenticate", "Bearer").status(401).json({ error: "Authentication required" });
}

export function requestLogger(req, res, next) {
  const startedAt = process.hrtime.bigint();

  res.once("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const url = req.originalUrl || req.url;
    console.log(`${req.method} ${url} ${res.statusCode} ${durationMs.toFixed(1)}ms`);
  });

  next();
}

export function validateId(resource = "resource") {
  return (req, res, next) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ error: `Invalid ${resource} ID` });
    }

    next();
  };
}

export async function requireAuth(req, res, next) {
  const match = /^Bearer\s+(.+)$/i.exec(req.get("Authorization") || "");
  if (!match) return sendAuthenticationRequired(res);

  let claims;
  try {
    claims = verifyToken(match[1]);
  } catch (error) {
    if (["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error.name)) {
      return sendAuthenticationRequired(res);
    }
    return next(error);
  }

  if (!claims || typeof claims !== "object" || typeof claims.sub !== "string") {
    return sendAuthenticationRequired(res);
  }

  try {
    const user = await User.findById(claims.sub);
    if (!user) return sendAuthenticationRequired(res);
    req.user = user;
    return next();
  } catch (error) {
    if (error.name === "CastError") return sendAuthenticationRequired(res);
    return next(error);
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return sendAuthenticationRequired(res);
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    return next();
  };
}
