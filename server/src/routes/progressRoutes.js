const express = require("express");
const {
  listProgress,
  createProgress,
  deleteProgress
} = require("../controllers/progressController");
const protect = require("../middleware/auth");

const router = express.Router();

router.get("/", protect, listProgress);
router.post("/", protect, createProgress);
router.delete("/:id", protect, deleteProgress);

module.exports = router;
