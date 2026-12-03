const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, test } = require('node:test');

const cacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'fincollab-market-cache-'));
process.env.MARKET_CACHE_DB_PATH = path.join(cacheDirectory, 'market.sqlite');

const cache = require('../engine/marketCache');
const { createBatchHandler, createQuoteHandler } = require('../routes/market');

after(() => {
  cache.closeDatabase();
  fs.rmSync(cacheDirectory, { recursive: true, force: true });
});

function makeResponse() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    }
  };
}

function quoteSummary(price) {
  return {
    price: {
      longName: 'Example Corporation',
      regularMarketPrice: price,
      regularMarketPreviousClose: price - 2,
      regularMarketChange: 2,
      regularMarketChangePercent: 0.02,
      regularMarketVolume: 1000,
      averageDailyVolume3Month: 900,
      marketCap: 500000,
      currency: 'USD',
      exchangeName: 'NYSE',
      marketState: 'REGULAR'
    },
    summaryDetail: { fiftyTwoWeekHigh: price + 10, fiftyTwoWeekLow: price - 10 },
    defaultKeyStatistics: { trailingEps: 4 }
  };
}

async function call(handler, ticker) {
  const response = makeResponse();
  await handler({ params: { ticker } }, response);
  return response;
}

async function callBatch(handler, tickers) {
  const response = makeResponse();
  await handler({ query: { tickers } }, response);
  return response;
}

test('SQLite cache separates symbol/endpoint/params and expires entries by TTL', () => {
  const params = { modules: ['price'] };
  cache.setCachedValue('NVDA', 'quoteSummary', params, { price: 140 }, 1000);

  assert.deepEqual(
    cache.getCachedValue('NVDA', 'quoteSummary', params, 500, 1499),
    { value: { price: 140 }, fetchedAt: 1000 }
  );
  assert.equal(cache.getCachedValue('NVDA', 'quoteSummary', params, 500, 1501), null);
  assert.equal(cache.getCachedValue('AAPL', 'quoteSummary', params, 500, 1499), null);
  assert.equal(cache.getCachedValue('NVDA', 'quoteSummary', { modules: ['summaryDetail'] }, 500, 1499), null);
});

test('quote handler fetches once and reuses a fresh cached Yahoo response', async () => {
  let fetchCount = 0;
  const handler = createQuoteHandler({
    yahooClient: {
      async quoteSummary() {
        fetchCount += 1;
        return quoteSummary(150 + fetchCount);
      }
    },
    cache,
    offlineMode: () => false,
    ttlMs: 60000
  });

  const first = await call(handler, 'CACHEHIT');
  const second = await call(handler, 'CACHEHIT');

  assert.equal(first.statusCode, 200);
  assert.equal(first.payload.price, 151);
  assert.deepEqual(second.payload, first.payload);
  assert.equal(fetchCount, 1);
});

test('offline quote handler serves a fresh cache entry and errors on a cache miss', async () => {
  let fetchCount = 0;
  const handler = createQuoteHandler({
    yahooClient: {
      async quoteSummary() {
        fetchCount += 1;
        return quoteSummary(175);
      }
    },
    cache,
    offlineMode: () => true,
    ttlMs: 60000
  });

  const cached = await call(handler, 'CACHEHIT');
  const missing = await call(handler, 'UNCACHED');

  assert.equal(cached.statusCode, 200);
  assert.equal(cached.payload.price, 151);
  assert.equal(missing.statusCode, 500);
  assert.deepEqual(Object.keys(missing.payload).sort(), ['detail', 'error']);
  assert.equal(fetchCount, 0);
});

test('Yahoo failures return an error instead of a cached success-shaped fallback', async () => {
  const handler = createQuoteHandler({
    yahooClient: {
      async quoteSummary() {
        throw new Error('Yahoo is unavailable');
      }
    },
    cache,
    offlineMode: () => false,
    ttlMs: 60000
  });

  const response = await call(handler, 'PROVIDERFAIL');

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.payload, {
    error: 'Could not fetch quote for PROVIDERFAIL',
    detail: 'Yahoo is unavailable'
  });
  assert.equal(cache.getCachedValue(
    'PROVIDERFAIL',
    'quoteSummary',
    { modules: ['price', 'summaryDetail', 'defaultKeyStatistics'] },
    60000
  ), null);
});

test('batch endpoint caches per-symbol quotes and fetches only missing tickers', async () => {
  cache.setCachedValue('BATCHCACHED', 'quote', {}, {
    ticker: 'BATCHCACHED',
    price: 90,
    change: 1,
    changePct: 1.1
  });
  let fetchedTickers;
  const handler = createBatchHandler({
    yahooClient: {
      async quote(tickers) {
        fetchedTickers = tickers;
        return tickers.map(symbol => ({
          symbol,
          regularMarketPrice: 100,
          regularMarketChange: 2,
          regularMarketChangePercent: 2
        }));
      }
    },
    cache,
    offlineMode: () => false,
    ttlMs: 60000
  });

  const response = await callBatch(handler, 'BATCHCACHED,BATCHMISS');

  assert.equal(response.statusCode, 200);
  assert.deepEqual(fetchedTickers, ['BATCHMISS']);
  assert.deepEqual(response.payload.map(quote => quote.ticker), ['BATCHCACHED', 'BATCHMISS']);
  assert.equal(response.payload[0].price, 90);
  assert.equal(response.payload[1].price, 100);
});

test('offline batch requests use only fresh cache and error when any ticker is missing', async () => {
  cache.setCachedValue('BATCHOFFLINE', 'quote', {}, {
    ticker: 'BATCHOFFLINE',
    price: 110,
    change: 1,
    changePct: 0.9
  });
  let fetchCount = 0;
  const handler = createBatchHandler({
    yahooClient: {
      async quote() {
        fetchCount += 1;
        return [];
      }
    },
    cache,
    offlineMode: () => true,
    ttlMs: 60000
  });

  const cached = await callBatch(handler, 'BATCHOFFLINE');
  const missing = await callBatch(handler, 'BATCHOFFLINE,NOTCACHED');

  assert.equal(cached.statusCode, 200);
  assert.equal(cached.payload[0].price, 110);
  assert.equal(missing.statusCode, 500);
  assert.deepEqual(Object.keys(missing.payload).sort(), ['detail', 'error']);
  assert.equal(fetchCount, 0);
});
