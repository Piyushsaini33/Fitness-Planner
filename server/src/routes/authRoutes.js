const express = require("express");
const {
  register,
  login,
  getMe,
  updateProfile,
  forgotPassword,
  resetPassword
} = require("../controllers/authController");
const protect = require("../middleware/auth");
const validate = require("../middleware/validate");
const { authLimiter, passwordResetLimiter } = require("../middleware/rateLimiters");
const { savedProfileSchema } = require("../schemas/profileSchemas");

const router = express.Router();

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.get("/me", protect, getMe);
router.patch("/profile", protect, validate(savedProfileSchema), updateProfile);
router.post("/forgot-password", passwordResetLimiter, forgotPassword);
router.post("/reset-password", passwordResetLimiter, resetPassword);

module.exports = router;
