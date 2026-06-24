const express = require("express");
const router = express.Router();
// Submit feedback
router.post("/", async (req, res) => {
  res.status(201).json({ 
    success: true, 
    message: "Feedback submitted successfully statelessly!", 
    data: req.body 
  });
});

// Get all feedback
router.get("/", async (req, res) => {
  res.status(200).json({
    success: true,
    count: 0,
    data: []
  });
});

module.exports = router;
