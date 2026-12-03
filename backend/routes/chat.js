const express = require('express');
const router = express.Router();

router.post('/', (req, res) => {
  const { message } = req.body;
  if (typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ reply: 'Please enter a question or financial topic.' });
  }

  res.json({
    reply: 'Financial Q&A is planned and not implemented. Run a specialist analysis query to see verdicts and retrieved evidence.'
  });
});

module.exports = router;
