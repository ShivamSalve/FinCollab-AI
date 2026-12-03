/**
 * FinCollab AI — Live Market Data Routes (Yahoo Finance)
 * Provides real-time quotes, historical OHLCV, and ticker search
 * via the yahoo-finance2 package (unofficial, no API key required)
 */
const express = require('express');
const router = express.Router();
const YahooFinance = require('yahoo-finance2').default;
const yahooFinance = new YahooFinance({ suppressNotices: ['yahooSurvey'] });
const marketCache = require('../engine/marketCache');

const QUOTE_CACHE_ENDPOINT = 'quoteSummary';
const QUOTE_CACHE_PARAMS = { modules: ['price', 'summaryDetail', 'defaultKeyStatistics'] };

function getCacheTtl(variableName) {
  const configured = process.env[variableName];
  if (configured === undefined || configured === '') return 60000;
  const ttlMs = Number(configured);
  if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) {
    throw new Error(`${variableName} must be a positive integer`);
  }
  return ttlMs;
}

function normalizeQuote(ticker, quote, timestamp) {
  const p = quote.price;
  const sd = quote.summaryDetail;
  const ks = quote.defaultKeyStatistics;

  return {
    ticker,
    name: p?.longName || p?.shortName || ticker,
    price: p?.regularMarketPrice ?? null,
    previousClose: p?.regularMarketPreviousClose ?? null,
    change: p?.regularMarketChange ?? null,
    changePct: p?.regularMarketChangePercent != null
      ? (p.regularMarketChangePercent * 100).toFixed(2)
      : null,
    volume: p?.regularMarketVolume ?? null,
    avgVolume: p?.averageDailyVolume3Month ?? null,
    marketCap: p?.marketCap ?? null,
    fiftyTwoWeekHigh: sd?.fiftyTwoWeekHigh ?? null,
    fiftyTwoWeekLow: sd?.fiftyTwoWeekLow ?? null,
    beta: sd?.beta ?? null,
    peRatio: sd?.trailingPE ?? null,
    forwardPE: sd?.forwardPE ?? null,
    dividendYield: sd?.dividendYield != null
      ? (sd.dividendYield * 100).toFixed(2)
      : null,
    eps: ks?.trailingEps ?? null,
    currency: p?.currency ?? 'USD',
    exchangeName: p?.exchangeName ?? null,
    marketState: p?.marketState ?? null,
    timestamp
  };
}

function createQuoteHandler({
  yahooClient = yahooFinance,
  cache = marketCache,
  offlineMode = () => (process.env.MARKET_DATA_OFFLINE || '').toLowerCase() === 'true',
  ttlMs = getCacheTtl('MARKET_QUOTE_CACHE_TTL_MS')
} = {}) {
  return async (req, res) => {
    const ticker = req.params.ticker.toUpperCase();
    try {
      const cached = cache.getCachedValue(ticker, QUOTE_CACHE_ENDPOINT, QUOTE_CACHE_PARAMS, ttlMs);
      if (cached) {
        return res.json(cached.value);
      }

      if (offlineMode()) {
        return res.status(500).json({
          error: `Could not fetch quote for ${ticker}`,
          detail: 'Offline mode enabled and no fresh cached quote is available'
        });
      }

      const quote = await yahooClient.quoteSummary(ticker, QUOTE_CACHE_PARAMS);
      const fetchedAt = Date.now();
      const result = normalizeQuote(ticker, quote, new Date(fetchedAt).toISOString());
      cache.setCachedValue(ticker, QUOTE_CACHE_ENDPOINT, QUOTE_CACHE_PARAMS, result, fetchedAt);
      return res.json(result);
    } catch (err) {
      console.error(`[Market] Quote error for ${ticker}:`, err.message);
      return res.status(500).json({ error: `Could not fetch quote for ${ticker}`, detail: err.message });
    }
  };
}

/**
 * GET /api/market/quote/:ticker
 * Returns a cached Yahoo Finance quote while it is fresh, otherwise fetches and caches it.
 */
router.get('/quote/:ticker', createQuoteHandler());

function normalizeBatchQuote(quote) {
  return {
    ticker: quote.symbol,
    price: quote.regularMarketPrice,
    change: quote.regularMarketChange,
    changePct: quote.regularMarketChangePercent
  };
}

function createBatchHandler({
  yahooClient = yahooFinance,
  cache = marketCache,
  offlineMode = () => (process.env.MARKET_DATA_OFFLINE || '').toLowerCase() === 'true',
  ttlMs = getCacheTtl('MARKET_BATCH_CACHE_TTL_MS')
} = {}) {
  return async (req, res) => {
    try {
      const tickers = (req.query.tickers || '')
        .split(',')
        .map(ticker => ticker.trim().toUpperCase())
        .filter(Boolean);
      if (!tickers.length) return res.json([]);

      const cachedQuotes = new Map();
      const missingTickers = [];
      for (const ticker of new Set(tickers)) {
        const cached = cache.getCachedValue(ticker, 'quote', {}, ttlMs);
        if (cached) cachedQuotes.set(ticker, cached.value);
        else missingTickers.push(ticker);
      }

      if (offlineMode() && missingTickers.length) {
        throw new Error(`Offline mode enabled; no fresh cached quote for ${missingTickers.join(', ')}`);
      }

      if (missingTickers.length) {
        const quotes = await yahooClient.quote(missingTickers);
        const fetchedAt = Date.now();
        for (const quote of quotes) {
          const result = normalizeBatchQuote(quote);
          cachedQuotes.set(result.ticker, result);
          cache.setCachedValue(result.ticker, 'quote', {}, result, fetchedAt);
        }
      }

      return res.json(tickers.map(ticker => cachedQuotes.get(ticker)).filter(Boolean));
    } catch (error) {
      console.error('[Market] Batch Quote error:', error.message);
      return res.status(500).json({ error: 'Could not fetch batch quotes', detail: error.message });
    }
  };
}

/**
 * GET /api/market/batch?tickers=AAPL,MSFT,TSLA
 * Returns fresh cached quotes or fetches and caches missing Yahoo Finance quotes.
 */
router.get('/batch', createBatchHandler());

/**
 * GET /api/market/history/:ticker?period=6m&benchmark=true
 * Returns OHLCV history for the ticker + optional S&P 500 (^GSPC) benchmark
 * period: "1m" | "3m" | "6m" (default 6m)
 */
router.get('/history/:ticker', async (req, res) => {
  const ticker = req.params.ticker.toUpperCase();
  const period = req.query.period || '6m';
  const includeBenchmark = req.query.benchmark !== 'false';

  // Compute date range
  const now = new Date();
  const from = new Date(now);
  if (period === '1m') from.setMonth(from.getMonth() - 1);
  else if (period === '3m') from.setMonth(from.getMonth() - 3);
  else from.setMonth(from.getMonth() - 6);

  // Determine interval based on period
  const interval = period === '1m' ? '1d' : '1wk';

  try {
    const [tickerHistory, spHistory] = await Promise.all([
      yahooFinance.historical(ticker, {
        period1: from.toISOString().split('T')[0],
        period2: now.toISOString().split('T')[0],
        interval
      }),
      includeBenchmark
        ? yahooFinance.historical('^GSPC', {
            period1: from.toISOString().split('T')[0],
            period2: now.toISOString().split('T')[0],
            interval
          })
        : Promise.resolve([])
    ]);

    // Normalise to % return from first data point
    const normalise = (data) => {
      if (!data || data.length === 0) return [];
      const base = data[0].close;
      return data.map(d => ({
        date: d.date instanceof Date
          ? d.date.toISOString().split('T')[0]
          : String(d.date).split('T')[0],
        close: d.close,
        pctReturn: base ? +((((d.close - base) / base) * 100).toFixed(2)) : 0
      }));
    };

    res.json({
      ticker,
      period,
      interval,
      data: normalise(tickerHistory),
      benchmark: includeBenchmark ? normalise(spHistory) : [],
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error(`[Market] History error for ${ticker}:`, err.message);
    res.status(500).json({ error: `Could not fetch history for ${ticker}`, detail: err.message });
  }
});

/**
 * GET /api/market/search?q=NVDA
 * Ticker / company name search suggestions
 */
router.get('/search', async (req, res) => {
  const q = req.query.q || '';
  if (!q) return res.json({ results: [] });
  try {
    const results = await yahooFinance.search(q, { quotesCount: 8, newsCount: 0 });
    res.json({
      results: (results.quotes || [])
        .filter(r => r.quoteType === 'EQUITY' || r.quoteType === 'ETF')
        .slice(0, 8)
        .map(r => ({
          ticker: r.symbol,
          name: r.longname || r.shortname || r.symbol,
          exchange: r.exchange,
          type: r.quoteType
        }))
    });
  } catch (err) {
    console.error('[Market] Search error:', err.message);
    res.status(500).json({ error: 'Search failed', detail: err.message });
  }
});

module.exports = router;
module.exports.createQuoteHandler = createQuoteHandler;
module.exports.createBatchHandler = createBatchHandler;
