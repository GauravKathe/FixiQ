const mongoose = require("mongoose");

const ScriptSchema = new mongoose.Schema({
  name: String,
  description: String,
  downloadLink: String,
  domain: String,
  prompt: String,
  content: String,
  language: String,
  extension: String,
  storagePath: String,
  source: {
    type: String,
    default: "ai",
  },
}, { timestamps: true });

module.exports = mongoose.model("Script", ScriptSchema);
