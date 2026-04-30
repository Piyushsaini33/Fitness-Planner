const mongoose = require("mongoose");

const planSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    profile: {
      age: Number,
      gender: String,
      height: Number,
      weight: Number,
      goal: String,
      activity: Number,
      diet: String,
      injury: String,
      time: String,
      foodRestrictions: String,
      calories: Number
    },
    result: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    },
    completion: {
      type: [
        {
          day: String,
          status: {
            type: String,
            enum: ["pending", "done", "skipped", "rest"],
            default: "pending"
          },
          completedAt: Date
        }
      ],
      default: []
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Plan", planSchema);
