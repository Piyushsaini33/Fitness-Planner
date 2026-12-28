const { z } = require("zod");

const genderSchema = z.enum(["male", "female"]);
const goalSchema = z.enum(["maintain", "loss", "gain"]);
const dietSchema = z.enum(["veg", "nonveg", "keto"]);
const injurySchema = z.enum(["none", "back", "knee"]);
const timeSchema = z.enum(["15", "30", "60"]);

const numberFromInput = (schema) => z.coerce.number().pipe(schema);

const profileFields = {
  age: numberFromInput(z.number().int().min(13).max(100)),
  gender: genderSchema,
  height: numberFromInput(z.number().min(80).max(250)),
  weight: numberFromInput(z.number().min(25).max(350)),
  activity: numberFromInput(z.number().min(1.1).max(2.2)),
  goal: goalSchema,
  diet: dietSchema,
  injury: injurySchema,
  time: timeSchema,
  foodRestrictions: z.string().trim().max(300).optional().default("")
};

const savedProfileSchema = z.object(profileFields).partial().strict();

const planProfilePatchSchema = z.object({
  ...profileFields,
  calories: numberFromInput(z.number().int().min(800).max(6000))
}).partial().strict();

const planProfileSchema = z.object({
  ...profileFields,
  calories: numberFromInput(z.number().int().min(800).max(6000))
}).strict();

module.exports = {
  savedProfileSchema,
  planProfilePatchSchema,
  planProfileSchema
};
