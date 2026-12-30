const { z } = require("zod");

const askSchema = z.object({
  question: z.string().trim().min(3).max(1000)
}).strict();

module.exports = { askSchema };
