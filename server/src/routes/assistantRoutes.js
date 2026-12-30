const express = require("express");
const { askQuestion } = require("../controllers/assistantController");
const protect = require("../middleware/auth");
const validate = require("../middleware/validate");
const { aiGenerationLimiter } = require("../middleware/rateLimiters");
const { askSchema } = require("../schemas/assistantSchemas");

const router = express.Router();

router.post("/ask", protect, aiGenerationLimiter, validate(askSchema), askQuestion);

module.exports = router;
