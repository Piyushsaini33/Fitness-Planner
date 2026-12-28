const { z } = require("zod");

const optionalMeasurement = z.coerce.number().positive().max(500);

const progressSchema = z.object({
  date: z.iso.date(),
  weight: optionalMeasurement.optional(),
  waist: optionalMeasurement.optional(),
  chest: optionalMeasurement.optional(),
  notes: z.string().trim().max(1000).optional()
}).strict();

const completionSchema = z.object({
  day: z.string().trim().min(1).max(40),
  status: z.enum(["pending", "done", "skipped", "rest"])
}).strict();

module.exports = { progressSchema, completionSchema };
