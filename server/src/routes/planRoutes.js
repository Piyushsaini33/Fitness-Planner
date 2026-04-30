const express = require("express");
const Plan = require("../models/Plan");
const protect = require("../middleware/auth");

const router = express.Router();

function buildPrompt(profile) {
  const {
    age,
    gender,
    height,
    weight,
    goal,
    activity,
    diet,
    injury,
    time,
    foodRestrictions,
    calories
  } = profile;

  return `
You are a professional fitness planner.

Return ONLY valid JSON. No explanation, no markdown, no extra text.

STRICT RULES (MUST FOLLOW):
- Do NOT leave any field empty.
- Do NOT skip any required field.
- Ensure JSON is always valid and properly formatted.
- Workout plan MUST contain EXACTLY 7 days.
- Each day MUST have complete details.
- If any rule is broken, the response is INVALID.

FORMAT:
{
  "mealPlan": {
    "breakfast": { "name": "", "calories": "", "protein": "" },
    "lunch": { "name": "", "calories": "", "protein": "" },
    "dinner": { "name": "", "calories": "", "protein": "" },
    "snacks": { "name": "", "calories": "", "protein": "" }
  },
  "workoutPlan": {
    "schedule": [
      {
        "day": "Day 1",
        "focus": "",
        "warmup": "",
        "exercises": [
          { "name": "", "sets": "", "reps": "", "rest": "" }
        ],
        "cooldown": ""
      }
    ]
  },
  "notes": ""
}

WORKOUT INSTRUCTIONS:
- Always generate a FULL 7-day weekly plan.
- Use proper split based on level:
  - Beginner -> Full Body
  - Intermediate -> Upper/Lower or Push/Pull/Legs
  - Advanced -> Push/Pull/Legs or Muscle Split
- Each day MUST include day, focus, warmup, exercises, and cooldown.
- Workout days should include 5-6 exercises. Rest days should use an empty exercises array.
- At least 1 day must be a rest day.
- Avoid risky exercises if injury is mentioned.

MEAL PLAN RULES:
- Simple, affordable, Indian-friendly diet.
- Must match goal, diet preference, restrictions, and calories target.
- Each meal MUST include name, calories, and protein.

NOTES RULE:
- Give short practical advice about hydration, sleep, and consistency.

User Details:
Age: ${age}
Gender: ${gender}
Height: ${height}
Weight: ${weight}
Goal: ${goal}
Activity Level: ${activity}
Diet Type: ${diet}
Injury: ${injury}
Time Available: ${time}
Food Restrictions: ${foodRestrictions || "none"}
Calories Target: ${calories}
`;
}

function validateProfile(profile) {
  const required = ["age", "gender", "height", "weight", "goal", "activity", "diet", "injury", "time", "calories"];
  const missing = required.filter((field) => profile[field] === undefined || profile[field] === "");

  if (missing.length) {
    return `Missing required fields: ${missing.join(", ")}`;
  }

  return null;
}

function buildCompletion(schedule = []) {
  return schedule.map((day) => ({
    day: day.day,
    status: day.focus === "Rest" || !day.exercises?.length ? "rest" : "pending"
  }));
}

async function generateAiPlan(profile) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
      messages: [{ role: "user", content: buildPrompt(profile) }],
      response_format: { type: "json_object" },
      max_tokens: 3000
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    let details = errorText;

    try {
      details = JSON.parse(errorText);
    } catch (_error) {
      details = errorText;
    }

    const providerMessage = details?.error?.message || details?.message || String(details);
    const message = providerMessage.toLowerCase().includes("user not found")
      ? "OpenRouter API key is invalid or belongs to a deleted account"
      : "AI provider failed";

    const error = new Error(message);
    error.status = 502;
    error.details = details;
    throw error;
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;

  if (!content) {
    const error = new Error("Empty AI response");
    error.status = 500;
    throw error;
  }

  try {
    return JSON.parse(content.replace(/```json/g, "").replace(/```/g, "").trim());
  } catch (_error) {
    const error = new Error("AI did not return valid JSON");
    error.status = 500;
    error.raw = content;
    throw error;
  }
}

router.get("/", protect, async (req, res, next) => {
  try {
    const plans = await Plan.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .select("profile result completion createdAt updatedAt");

    res.json({ plans });
  } catch (error) {
    next(error);
  }
});

router.post("/generate", protect, async (req, res, next) => {
  try {
    const profile = req.body;
    const validationError = validateProfile(profile);

    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    try {
      const result = await generateAiPlan(profile);
      const plan = await Plan.create({
        user: req.user._id,
        profile,
        result,
        completion: buildCompletion(result?.workoutPlan?.schedule)
      });

      return res.status(201).json({ plan });
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message,
        details: error.details,
        raw: error.raw
      });
    }
  } catch (error) {
    next(error);
  }
});

router.post("/:id/regenerate", protect, async (req, res, next) => {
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

    const validationError = validateProfile(profile);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    try {
      const result = await generateAiPlan(profile);
      existing.profile = profile;
      existing.result = result;
      existing.completion = buildCompletion(result?.workoutPlan?.schedule);
      await existing.save();

      return res.json({ plan: existing });
    } catch (error) {
      return res.status(error.status || 500).json({
        error: error.message,
        details: error.details,
        raw: error.raw
      });
    }
  } catch (error) {
    next(error);
  }
});

router.patch("/:id/completion", protect, async (req, res, next) => {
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
});

router.patch("/:id", protect, async (req, res, next) => {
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
});

router.delete("/:id", protect, async (req, res, next) => {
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
});

module.exports = router;
