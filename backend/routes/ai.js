const express = require('express');
const router = express.Router();
const Groq = require('groq-sdk');

const groq = process.env.GROQ_API_KEY?.trim()
  ? new Groq({ apiKey: process.env.GROQ_API_KEY.trim() })
  : null;

console.log('✦ AI Route Loaded. Key status:', groq ? 'Present' : 'MISSING');

function requireGroq(res) {
  if (groq) return true;
  res.status(503).json({ msg: 'AI features require GROQ_API_KEY in backend/.env' });
  return false;
}

router.post('/generate-tips', async (req, res) => {
  console.log('✦ AI Request: Processing tips for user transactions...');
  if (!requireGroq(res)) return;
  const { transactions, budgets } = req.body;

  try {
    const prompt = `
      You are a smart financial advisor. Analyze these 15 transactions and user budgets.
      Suggest 3-4 ultra-short tips. Be witty and specific.
      Return EXCLUSIVELY a JSON array of objects.
      Schema: [{"type": "string", "text": "html string", "icon": "emoji", "cls": "tip-green|tip-blue|tip-amber|tip-purple"}]
      
      DATA: ${JSON.stringify({ transactions: transactions.slice(0, 15), budgets })}
    `;

    console.log('✦ AI Request: Sending prompt to Groq...');
    const chatCompletion = await groq.chat.completions.create({
      messages: [
        { role: 'system', content: 'You only output valid JSON arrays. Never include conversational text outside the JSON.' },
        { role: 'user', content: prompt }
      ],
      model: 'llama-3.3-70b-versatile',
      temperature: 0.1,
      response_format: { type: "json_object" }
    });

    console.log('✦ AI Request: Received response from Groq');
    let content = chatCompletion.choices[0].message.content.trim();
    
    // Safety check for common AI JSON wrapping
    if (content.startsWith('```json')) content = content.replace(/```json|```/g, '').trim();
    
    const parsed = JSON.parse(content);
    const finalTips = Array.isArray(parsed) ? parsed : (parsed.tips || parsed.insights || []);
    
    console.log(`✦ AI Request: Success! Sending ${finalTips.length} tips to frontend.`);
    res.json(finalTips);
  } catch (err) {
    console.error('!!! AI Request FAILED:', err.message);
    if (err.response) console.error('!!! Groq API Details:', err.response.data);
    res.status(500).json({ msg: 'AI analysis failed', error: err.message });
  }
});

// @route   POST /api/ai/categorize
// @desc    Predict category from description
router.post('/categorize', async (req, res) => {
  const { description } = req.body;
  if (!description) return res.status(400).json({ msg: 'Description is required' });
  if (!requireGroq(res)) return;

  try {
    const prompt = `
      You are an expert at personal finance. Categorize the following transaction description into exactly ONE of these categories:
      "groceries", "rent", "entertainment", "dining", "transport", "health", "shopping", "utilities", "investment".
      
      Description: "${description}"
      
      Return ONLY the category name in lowercase. No other text.
    `;

    const chatCompletion = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'llama-3.3-70b-versatile',
      temperature: 0,
      max_tokens: 10
    });

    const category = chatCompletion.choices[0].message.content.trim().toLowerCase();
    res.json({ category });
  } catch (err) {
    console.error('Categorization error:', err.message);
    res.status(500).json({ msg: 'AI categorization failed' });
  }
});

// @route   POST /api/ai/forecast
// @desc    Generate a spending forecast for next month
router.post('/forecast', async (req, res) => {
  const { transactions, balance } = req.body;
  if (!requireGroq(res)) return;
  
  try {
    const prompt = `
      You are a high-level financial analyst. Based on these recent transactions and a current balance of ₹${balance}, 
      provide a "Next Month Forecast".
      
      DATA: ${JSON.stringify(transactions.slice(0, 30))}
      
      Return a JSON object with:
      1. "predictedSpend": (number)
      2. "confidence": (0-100)
      3. "primaryRisk": (string, 10 words max)
      4. "savingsGoal": (number)
      5. "advice": (string, 20 words max)
    `;

    const chatCompletion = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'llama-3.3-70b-versatile',
      temperature: 0.5,
      response_format: { type: "json_object" }
    });

    res.json(JSON.parse(chatCompletion.choices[0].message.content));
  } catch (err) {
    console.error('Forecast error:', err.message);
    res.status(500).json({ msg: 'AI forecast failed' });
  }
});

// @route   POST /api/ai/simulate
// @desc    Simulate investment returns based on risk
router.post('/simulate', async (req, res) => {
  const { amount, risk } = req.body;
  if (!requireGroq(res)) return;
  
  try {
    const prompt = `
      As a financial AI, simulate a 30-day investment performance for ₹${amount} with a "${risk}" risk profile.
      
      Return a JSON object:
      1. "finalValue": (number)
      2. "percentageChange": (number)
      3. "narrative": (string, 15 words max)
      4. "marketScenario": (string, 10 words max)
    `;

    const chatCompletion = await groq.chat.completions.create({
      messages: [{ role: 'user', content: prompt }],
      model: 'llama-3.3-70b-versatile',
      temperature: 0.8,
      response_format: { type: "json_object" }
    });

    res.json(JSON.parse(chatCompletion.choices[0].message.content));
  } catch (err) {
    res.status(500).json({ msg: 'Simulation failed' });
  }
});

module.exports = router;
