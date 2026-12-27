const { z } = require("zod");

const positiveNumber = z.preprocess((value) => {
  if (typeof value !== "string") return value;

  const match = value.trim().match(/^(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : value;
}, z.coerce.number().positive().max(5000));
const nonEmptyText = z.string().trim().min(1).max(300);

const mealSchema = z.object({
  name: nonEmptyText,
  calories: positiveNumber,
  protein: positiveNumber
});

const exerciseSchema = z.object({
  name: nonEmptyText,
  sets: z.union([z.coerce.number().int().min(1).max(12), nonEmptyText]),
  reps: z.union([z.coerce.number().int().min(1).max(100), nonEmptyText]),
  rest: nonEmptyText
});

const daySchema = z.object({
  day: z.string().trim().min(1).max(40),
  focus: nonEmptyText,
  warmup: nonEmptyText,
  exercises: z.array(exerciseSchema).max(12),
  cooldown: nonEmptyText
});

const aiPlanSchema = z.object({
  mealPlan: z.object({
    breakfast: mealSchema,
    lunch: mealSchema,
    dinner: mealSchema,
    snacks: mealSchema
  }),
  workoutPlan: z.object({
    schedule: z.array(daySchema)
      .length(7)
      .superRefine((schedule, ctx) => {
        const hasRestDay = schedule.some((entry) => entry.exercises.length === 0 || /rest/i.test(entry.focus));
        if (!hasRestDay) {
          ctx.addIssue({
            code: "custom",
            message: "Workout schedule must include at least one rest day"
          });
        }
      })
      .transform((schedule) => schedule.map((day, index) => ({
        ...day,
        day: `Day ${index + 1}`
      })))
  }),
  notes: z.string().trim().min(1).max(1000)
});

module.exports = {
  aiPlanSchema
};
