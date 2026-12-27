const Progress = require("../models/Progress");

async function listProgress(req, res, next) {
  try {
    const entries = await Progress.find({ user: req.user._id })
      .sort({ date: -1 })
      .limit(30);

    res.json({ entries });
  } catch (error) {
    next(error);
  }
}

async function createProgress(req, res, next) {
  try {
    const { date, weight, waist, chest, notes } = req.body;

    if (!date) {
      return res.status(400).json({ error: "Date is required" });
    }

    const entry = await Progress.create({
      user: req.user._id,
      date,
      weight,
      waist,
      chest,
      notes
    });

    res.status(201).json({ entry });
  } catch (error) {
    next(error);
  }
}

async function deleteProgress(req, res, next) {
  try {
    const deleted = await Progress.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id
    });

    if (!deleted) {
      return res.status(404).json({ error: "Progress entry not found" });
    }

    res.json({ message: "Progress entry deleted" });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listProgress,
  createProgress,
  deleteProgress
};
