const express = require("express");
const {
  listPlans,
  generatePlan,
  regeneratePlan,
  updateCompletion,
  updatePlanProfile,
  deletePlan
} = require("../controllers/planController");
const protect = require("../middleware/auth");
const validate = require("../middleware/validate");
const { aiGenerationLimiter } = require("../middleware/rateLimiters");
const { planProfileSchema, planProfilePatchSchema } = require("../schemas/profileSchemas");
const { completionSchema } = require("../schemas/progressSchemas");

const router = express.Router();

router.get("/", protect, listPlans);
router.post("/generate", protect, aiGenerationLimiter, validate(planProfileSchema), generatePlan);
router.post("/:id/regenerate", protect, aiGenerationLimiter, regeneratePlan);
router.patch("/:id/completion", protect, validate(completionSchema), updateCompletion);
router.patch("/:id", protect, validate(planProfilePatchSchema), updatePlanProfile);
router.delete("/:id", protect, deletePlan);

module.exports = router;
