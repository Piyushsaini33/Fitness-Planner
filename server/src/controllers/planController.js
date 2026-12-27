const Plan = require("../models/Plan");
const { planProfileSchema } = require("../schemas/profileSchemas");
const { generateAiPlan } = require("../services/aiPlanService");
const AppError = require("../utils/AppError");

function buildCompletion(schedule = []) {
  return schedule.map((day) => ({
    day: day.day,
    status: day.focus === "Rest" || !day.exercises?.length ? "rest" : "pending"
  }));
}

async function listPlans(req, res, next) {
  try {
    const plans = await Plan.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .select("profile result completion createdAt updatedAt");

    res.json({ plans });
  } catch (error) {
    next(error);
  }
}

async function generatePlan(req, res, next) {
  try {
    const profile = req.body;
    const result = await generateAiPlan(profile);
    const plan = await Plan.create({
      user: req.user._id,
      profile,
      result,
      completion: buildCompletion(result.workoutPlan.schedule)
    });

    res.status(201).json({ plan });
  } catch (error) {
    next(error);
  }
}

async function regeneratePlan(req, res, next) {
  try {
    const existing = await Plan.findOne({ _id: req.params.id, user: req.user._id });
    if (!existing) {
      return res.status(404).json({ error: "Plan not found" });
    }

    const profile = {
      ...(existing.profile.toObject?.() || existing.profile),
      ...req.body
    };
    profile.calories = Number(profile.calories);

    const validation = planProfileSchema.safeParse(profile);
    if (!validation.success) {
      throw new AppError("Request validation failed", 400, {
        code: "VALIDATION_ERROR",
        logContext: validation.error.flatten()
      });
    }

    const result = await generateAiPlan(validation.data);
    existing.profile = validation.data;
    existing.result = result;
    existing.completion = buildCompletion(result.workoutPlan.schedule);
    await existing.save();

    res.json({ plan: existing });
  } catch (error) {
    next(error);
  }
}

async function updateCompletion(req, res, next) {
  try {
    const { day, status } = req.body;
    const allowedStatuses = ["pending", "done", "skipped", "rest"];

    if (!day || !allowedStatuses.includes(status)) {
      return res.status(400).json({ error: "Day and valid status are required" });
    }

    const plan = await Plan.findOne({ _id: req.params.id, user: req.user._id });
    if (!plan) {
      return res.status(404).json({ error: "Plan not found" });
    }

    const current = plan.completion.find((item) => item.day === day);
    if (current) {
      current.status = status;
      current.completedAt = status === "done" ? new Date() : undefined;
    } else {
      plan.completion.push({
        day,
        status,
        completedAt: status === "done" ? new Date() : undefined
      });
    }

    await plan.save();
    res.json({ plan });
  } catch (error) {
    next(error);
  }
}

async function updatePlanProfile(req, res, next) {
  try {
    const plan = await Plan.findOne({ _id: req.params.id, user: req.user._id });
    if (!plan) {
      return res.status(404).json({ error: "Plan not found" });
    }

    const profile = {
      ...(plan.profile.toObject?.() || plan.profile),
      ...req.body
    };

    plan.profile = profile;
    await plan.save();

    res.json({ plan });
  } catch (error) {
    next(error);
  }
}

async function deletePlan(req, res, next) {
  try {
    const deleted = await Plan.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id
    });

    if (!deleted) {
      return res.status(404).json({ error: "Plan not found" });
    }

    res.json({ message: "Plan deleted" });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listPlans,
  generatePlan,
  regeneratePlan,
  updateCompletion,
  updatePlanProfile,
  deletePlan
};
