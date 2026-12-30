const express = require("express");
const { getCoach } = require("../controllers/assistantController");
const protect = require("../middleware/auth");
const { aiGenerationLimiter } = require("../middleware/rateLimiters");

const router = express.Router();

router.get("/", protect, aiGenerationLimiter, getCoach);

module.exports = router;
