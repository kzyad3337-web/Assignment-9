import mongoose from "mongoose";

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
