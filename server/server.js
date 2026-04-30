const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const path = require("path");

dotenv.config({ path: path.join(__dirname, ".env") });

const connectDB = require("./src/config/db");
const authRoutes = require("./src/routes/authRoutes");
const planRoutes = require("./src/routes/planRoutes");
const progressRoutes = require("./src/routes/progressRoutes");

const app = express();
const PORT = process.env.PORT || 3000;

function normalizeOrigin(origin) {
  return origin?.trim().replace(/\/+$/, "");
}

const allowedOrigins = [
  process.env.CLIENT_URL,
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]
  .filter(Boolean)
  .flatMap((origin) => origin.split(","))
  .map(normalizeOrigin)
  .filter(Boolean);

connectDB();

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(normalizeOrigin(origin))) {
        return callback(null, true);
      }

      return callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true
  })
);
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "fitness-ai-api" });
});

app.use("/api/auth", authRoutes);
app.use("/api/plans", planRoutes);
app.use("/api/progress", progressRoutes);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status || 500).json({
    error: err.message || "Server crashed"
  });
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
