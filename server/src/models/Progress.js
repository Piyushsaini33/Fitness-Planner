const mongoose = require("mongoose");

const progressSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },
    date: {
      type: Date,
      required: true
    },
    weight: Number,
    waist: Number,
    chest: Number,
    notes: String
  },
  { timestamps: true }
);

module.exports = mongoose.model("Progress", progressSchema);
