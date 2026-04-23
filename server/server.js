const express = require("express");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

require("dotenv").config();
const API_KEY = process.env.OPENROUTER_API_KEY;

app.post("/generate", async (req, res) => {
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
  } = req.body;

  const prompt = `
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
    "breakfast": {
      "name": "",
      "calories": "",
      "protein": ""
    },
    "lunch": {
      "name": "",
      "calories": "",
      "protein": ""
    },
    "dinner": {
      "name": "",
      "calories": "",
      "protein": ""
    },
    "snacks": {
      "name": "",
      "calories": "",
      "protein": ""
    }
  },
  "workoutPlan": {
    "schedule": [
      {
        "day": "Day 1",
        "focus": "",
        "warmup": "",
        "exercises": [
          {
            "name": "",
            "sets": "",
            "reps": "",
            "rest": ""
          }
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
  • Beginner → Full Body
  • Intermediate → Upper/Lower or Push/Pull/Legs
  • Advanced → Push/Pull/Legs or Muscle Split

- Each day MUST include:
  • day (Day 1 to Day 7)
  • focus (muscle group or rest)
  • warmup (5–10 min activity)
  • exercises (5–6 exercises per workout day, empty array for rest day)
  • cooldown (stretching/light activity)

EXERCISE RULES:
- Each exercise MUST include:
  • name
  • sets
  • reps
  • rest

- Keep values realistic:
  • Muscle gain → 6–12 reps
  • Fat loss → 10–15 reps
  • Strength → 4–6 reps

- Avoid risky exercises if injury is mentioned.

REST DAY RULE:
- At least 1 day must be a rest day
- For rest day:
  • focus = "Rest"
  • warmup = "Light walking or mobility"
  • exercises = []
  • cooldown = "Stretching"

MEAL PLAN RULES:
- Simple, affordable, Indian-friendly diet
- Must match goal (fat loss / muscle gain / maintenance)
- Each meal MUST include:
  • name (dish name)
  • calories (e.g., "300 kcal")
  • protein (e.g., "15g")
- No empty fields

NOTES RULE:
- Give short practical advice (hydration, sleep, consistency)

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
Food Restrictions: ${foodRestrictions}
Calories Target: ${calories}
`;

  try {
    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
  model: "openai/gpt-4o-mini",
  messages: [{ role: "user", content: prompt }],
  response_format: { type: "json_object" },
  max_tokens: 3000
})
      }
    );

    const data = await response.json();

    let parsed;
    try {
      const content = data?.choices?.[0]?.message?.content;

if (!content) {
  return res.status(500).json({ error: "Empty AI response" });
}

let cleaned = content
  .replace(/```json/g, "")
  .replace(/```/g, "")
  .trim();

try {
  parsed = JSON.parse(cleaned);
} catch (e) {
  console.error("❌ JSON PARSE FAILED");
  console.log("RAW AI RESPONSE:\n", content);

  return res.status(500).json({
    error: "AI did not return valid JSON",
    raw: content
  });
}
    } catch (e) {
      return res.status(500).json({
        error: "AI did not return valid JSON",
        raw: data.choices[0].message.content
      });
    }

    res.json(parsed);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server crashed" });
  }
});

app.listen(3000, () => console.log("Server running on port 3000"));