const { aiPlanSchema } = require("../schemas/planSchemas");
const AppError = require("../utils/AppError");

const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 30000);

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

function isBlank(value) {
  return typeof value === "string" && value.trim() === "";
}

function normalizeWorkoutPlan(plan) {
  const schedule = plan?.workoutPlan?.schedule;
  if (!Array.isArray(schedule)) return plan;

  return {
    ...plan,
    workoutPlan: {
      ...plan.workoutPlan,
      schedule: schedule.map((day) => {
        const exercises = Array.isArray(day?.exercises) ? day.exercises : [];

        return {
          ...day,
          focus: isBlank(day?.focus) || !day?.focus
            ? exercises.length ? "Workout" : "Rest"
            : day.focus,
          warmup: isBlank(day?.warmup) || !day?.warmup
            ? "5-minute light cardio and dynamic stretching."
            : day.warmup,
          cooldown: isBlank(day?.cooldown) || !day?.cooldown
            ? "5-minute light stretching."
            : day.cooldown,
          exercises: exercises.map((exercise) => ({
            ...exercise,
            name: isBlank(exercise?.name) || !exercise?.name ? "Bodyweight exercise" : exercise.name,
            sets: isBlank(exercise?.sets) || !exercise?.sets ? 3 : exercise.sets,
            reps: isBlank(exercise?.reps) || !exercise?.reps ? 10 : exercise.reps,
            rest: isBlank(exercise?.rest) || !exercise?.rest ? "60 seconds" : exercise.rest
          }))
        };
      })
    }
  };
}

async function generateAiPlan(profile) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json"
    },
    signal: controller.signal,
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
      messages: [{ role: "user", content: buildPrompt(profile) }],
      response_format: { type: "json_object" },
      max_tokens: 3000
    })
  }).catch((error) => {
    if (error.name === "AbortError") {
      throw new AppError("AI provider timed out", 504, { code: "AI_TIMEOUT", cause: error });
    }

    throw new AppError("AI provider is unavailable", 502, { code: "AI_PROVIDER_UNAVAILABLE", cause: error });
  }).finally(() => clearTimeout(timeout));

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

    throw new AppError(message, 502, {
      code: "AI_PROVIDER_FAILED",
      logContext: { providerStatus: response.status, details }
    });
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;

  if (!content) {
    throw new AppError("AI provider returned an invalid plan", 502, { code: "AI_EMPTY_RESPONSE" });
  }

  let parsed;
  try {
    parsed = JSON.parse(content.replace(/```json/g, "").replace(/```/g, "").trim());
  } catch (_error) {
    throw new AppError("AI provider returned an invalid plan", 502, {
      code: "AI_INVALID_JSON",
      logContext: { rawLength: content.length }
    });
  }

  const validation = aiPlanSchema.safeParse(normalizeWorkoutPlan(parsed));
  if (!validation.success) {
    throw new AppError("AI provider returned an invalid plan", 502, {
      code: "AI_SCHEMA_INVALID",
      logContext: {
        issues: validation.error.issues.map(({ code, message, path }) => ({ code, message, path }))
      }
    });
  }

  return validation.data;
}

module.exports = {
  generateAiPlan
};
