const Plan = require("../models/Plan");
const Progress = require("../models/Progress");
const { askAiService, getAiCoach } = require("../services/aiPlanService");
const AppError = require("../utils/AppError");

async function askQuestion(req, res, next) {
  try {
    const result = await askAiService(req.body.question);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

function formatIsoDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

async function getCoach(req, res, next) {
  try {
    const [progress, latestPlan] = await Promise.all([
      Progress.find({ user: req.user._id }).sort({ date: -1 }).limit(500).select("date weight waist"),
      Plan.findOne({ user: req.user._id }).sort({ updatedAt: -1 }).select("profile completion")
    ]);
    const profile = req.user.profile || {};
    const planProfile = latestPlan?.profile?.toObject?.() || latestPlan?.profile || {};
    const age = Number(profile.age || planProfile.age);
    const goal = profile.goal || planProfile.goal;

    if (!Number.isInteger(age) || age < 13 || age > 100 || !["maintain", "loss", "gain"].includes(goal)) {
      throw new AppError("Add a valid age and goal to your profile before requesting coaching.", 400, {
        code: "COACH_PROFILE_REQUIRED"
      });
    }

    const result = await getAiCoach({
      age,
      goal,
      completion: (latestPlan?.completion || []).map(({ day, status }) => ({ day, status })),
      progress: progress.map((entry) => ({
        date: formatIsoDate(entry.date),
        ...(entry.weight != null ? { weight: entry.weight } : {}),
        ...(entry.waist != null ? { waist: entry.waist } : {})
      })).filter((entry) => entry.date)
    });
    res.json(result);
  } catch (error) {
    next(error);
  }
}

module.exports = { askQuestion, getCoach, formatIsoDate };
