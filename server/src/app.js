const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const pinoHttp = require("pino-http");

const authRoutes = require("./routes/authRoutes");
const planRoutes = require("./routes/planRoutes");
const progressRoutes = require("./routes/progressRoutes");
const assistantRoutes = require("./routes/assistantRoutes");
const coachRoutes = require("./routes/coachRoutes");
const { apiLimiter } = require("./middleware/rateLimiters");
const AppError = require("./utils/AppError");
const logger = require("./utils/logger");

function normalizeOrigin(origin) {
  return origin?.trim().replace(/\/+$/, "");
}

function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  const allowedOrigins = [
    process.env.CLIENT_URL,
    "http://localhost:5173",
    "http://127.0.0.1:5173"
  ]
    .filter(Boolean)
    .flatMap((origin) => origin.split(","))
    .map(normalizeOrigin)
    .filter(Boolean);

  app.use((req, res, next) => {
    req.id = req.headers["x-request-id"] || crypto.randomUUID();
    res.setHeader("X-Request-Id", req.id);
    next();
  });

  app.use(pinoHttp({ logger, genReqId: (req) => req.id }));
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(normalizeOrigin(origin))) {
          return callback(null, true);
        }

        return callback(new AppError("Origin is not allowed", 403, { code: "CORS_BLOCKED" }));
      },
      credentials: true
    })
  );
  app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || "100kb" }));
  app.use("/api", apiLimiter);

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "fitness-ai-api" });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/plans", planRoutes);
  app.use("/api/progress", progressRoutes);
  app.use("/api/assistant", assistantRoutes);
  app.use("/api/coach", coachRoutes);

  app.use((err, req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    const isOperational = err.isOperational || status < 500;
    const errorId = req.id;

    req.log.error({
      err,
      errorId,
      status,
      code: err.code,
      context: err.logContext
    }, "Request failed");

    res.status(status).json({
      error: isOperational ? err.message : "Internal server error",
      requestId: errorId
    });
  });

  return app;
}

module.exports = createApp;

