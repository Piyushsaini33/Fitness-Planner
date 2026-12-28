const express = require("express");
const {
  listProgress,
  createProgress,
  deleteProgress
} = require("../controllers/progressController");
const protect = require("../middleware/auth");
const validate = require("../middleware/validate");
const { progressSchema } = require("../schemas/progressSchemas");

const router = express.Router();

router.get("/", protect, listProgress);
router.post("/", protect, validate(progressSchema), createProgress);
router.delete("/:id", protect, deleteProgress);

module.exports = router;
