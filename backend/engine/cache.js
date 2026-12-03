const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CACHE_DIR = path.join(__dirname, '..', 'data', 'llm_cache');

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

function getCacheKey(agent, ticker, date, prompt, model, temperature, seed) {
  const data = JSON.stringify({ agent, ticker, date, prompt, model, temperature, seed });
  return crypto.createHash('sha256').update(data).digest('hex');
}

function getCachedResponse(agent, ticker, date, prompt, model, temperature, seed) {
  const key = getCacheKey(agent, ticker, date, prompt, model, temperature, seed);
  const cacheFile = path.join(CACHE_DIR, `${key}.json`);
  if (fs.existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      return {
        response: cached.response,
        usage: cached.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
      };
    } catch (e) {
      console.warn(`Cache read error for ${key}:`, e.message);
    }
  }
  return null;
}

function setCachedResponse(agent, ticker, date, prompt, model, temperature, seed, response, usage = {}) {
  const key = getCacheKey(agent, ticker, date, prompt, model, temperature, seed);
  const cacheFile = path.join(CACHE_DIR, `${key}.json`);
  try {
    fs.writeFileSync(cacheFile, JSON.stringify({
      key, agent, ticker, date, model, temperature, seed, response, usage
    }, null, 2));
  } catch (e) {
    console.warn(`Cache write error for ${key}:`, e.message);
  }
}

module.exports = {
  getCachedResponse,
  setCachedResponse,
  getCacheKey
};
