const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
const express = require('express');
const User = require('../models/User');

process.env.GROQ_API_KEY = '';
const marketCacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'fincollab-contract-'));
process.env.MARKET_CACHE_DB_PATH = path.join(marketCacheDirectory, 'market.sqlite');

const app = express();
app.use(express.json());
app.use('/api/auth', require('../routes/auth'));
app.use('/api/chat', require('../routes/chat'));
app.use('/api/fincollab', require('../routes/fincollab'));
app.use('/api/market', require('../routes/market'));

const contractsDirectory = path.resolve(__dirname, '../../contracts');
const contracts = fs.readdirSync(contractsDirectory)
  .filter(file => file.endsWith('.json'))
  .map(file => JSON.parse(fs.readFileSync(path.join(contractsDirectory, file), 'utf8')));
const nullableFields = {
  'fincollab-evaluation': new Set(['accuracy', 'f1', 'calmar', 'ablation']),
  'market-quote': new Set([
    'price', 'previousClose', 'change', 'changePct', 'volume', 'avgVolume',
    'marketCap', 'fiftyTwoWeekHigh', 'fiftyTwoWeekLow', 'beta', 'peRatio',
    'forwardPE', 'dividendYield', 'eps', 'exchangeName', 'marketState'
  ]),
  'market-batch': new Set(['price', 'change', 'changePct'])
};
const optionalFields = {
  'market-batch': new Set(['price', 'change', 'changePct']),
  'market-search': new Set(['exchange'])
};

let server;
let baseUrl;

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
  require('../engine/marketCache').closeDatabase();
  fs.rmSync(marketCacheDirectory, { recursive: true, force: true });
});

function assertResponseShape(actual, expected, contractId, location = '$') {
  if (actual === null) {
    assert.ok(nullableFields[contractId]?.has(location.split('.').pop()), `${location} must not be null`);
    return;
  }

  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${location} must be an array`);
    if (expected.length > 0) {
      actual.forEach((item, index) => {
        assertResponseShape(item, expected[0], contractId, `${location}[${index}]`);
      });
    }
    return;
  }

  if (expected && typeof expected === 'object') {
    assert.ok(actual && typeof actual === 'object' && !Array.isArray(actual), `${location} must be an object`);
    for (const [key, value] of Object.entries(expected)) {
      if (!Object.prototype.hasOwnProperty.call(actual, key)) {
        assert.ok(optionalFields[contractId]?.has(key), `${location}.${key} is required`);
        continue;
      }
      assertResponseShape(actual[key], value, contractId, `${location}.${key}`);
    }
    return;
  }

  assert.equal(typeof actual, typeof expected, `${location} has the wrong type`);
}

for (const contract of contracts) {
  test(`API contract: ${contract.method} ${contract.url}`, { timeout: 30000 }, async () => {
    const response = await fetch(`${baseUrl}${contract.url}`, {
      method: contract.method,
      headers: contract.requestBody ? { 'Content-Type': 'application/json' } : undefined,
      body: contract.requestBody ? JSON.stringify(contract.requestBody) : undefined
    });
    const payload = await response.json();
    const variant = contract.responseExamples.find(example => example.status === response.status);

    assert.ok(variant, `unexpected HTTP status ${response.status}`);
    assertResponseShape(payload, variant.example, contract.id);
  });
}

for (const contractId of ['auth-login', 'auth-register']) {
  const contract = contracts.find(item => item.id === contractId);
  test(`API success contract: ${contract.url}`, { timeout: 30000 }, async () => {
    const originalFindOne = User.findOne;
    const originalSave = User.prototype.save;
    User.findOne = async () => contractId === 'auth-login' ? {
      _id: 'contract-user-id',
      name: 'Contract User',
      email: 'contract@example.test',
      income: 0,
      hasSetIncome: false,
      comparePassword: async () => true
    } : null;
    User.prototype.save = async function () { return this; };

    try {
      const requestBody = contractId === 'auth-login'
        ? { email: 'contract@example.test', password: 'valid-test-password' }
        : { name: 'Contract User', email: 'contract@example.test', password: 'valid-test-password' };
      const response = await fetch(`${baseUrl}${contract.url}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });
      const payload = await response.json();
      const variant = contract.responseExamples.find(example => example.status === 200);

      assert.equal(response.status, 200);
      assertResponseShape(payload, variant.example, contractId);
    } finally {
      User.findOne = originalFindOne;
      User.prototype.save = originalSave;
    }
  });
}

test('demo session is disabled outside Vercel unless explicitly enabled', async () => {
  const originalDemoMode = process.env.DEMO_MODE;
  const originalVercel = process.env.VERCEL;
  delete process.env.DEMO_MODE;
  delete process.env.VERCEL;

  try {
    const response = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
    assert.equal(response.status, 404);
  } finally {
    if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemoMode;
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
  }
});

test('income update succeeds while the demo database is disconnected', async () => {
  const originalMongoUri = process.env.MONGO_URI;
  process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/disconnected-test';

  try {
    const response = await fetch(`${baseUrl}/api/auth/income`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        userId: '000000000000000000000001',
        income: 40000
      })
    });
    const payload = await response.json();

    assert.equal(response.status, 200);
    assert.equal(payload.income, 40000);
    assert.equal(payload.hasSetIncome, true);
  } finally {
    if (originalMongoUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = originalMongoUri;
  }
});

test('demo session creates and returns the shared demo user', async () => {
  const originalDemoMode = process.env.DEMO_MODE;
  const originalVercel = process.env.VERCEL;
  const originalDemoEmail = process.env.DEMO_ACCOUNT_EMAIL;
  const originalMongoUri = process.env.MONGO_URI;
  const originalFindOne = User.findOne;
  const originalSave = User.prototype.save;
  const demoUser = {
    _id: '0123456789abcdef01234567',
    name: 'FinCollab Demo',
    email: 'demo@example.test',
    income: 0,
    hasSetIncome: false,
    isDemo: true
  };
  let lookupCount = 0;
  process.env.DEMO_MODE = 'true';
  delete process.env.VERCEL;
  delete process.env.MONGO_URI;
  process.env.DEMO_ACCOUNT_EMAIL = demoUser.email;
  User.findOne = async () => {
    lookupCount += 1;
    return null;
  };
  User.prototype.save = async function () {
    assert.equal(this.name, demoUser.name);
    assert.equal(this.email, demoUser.email);
    assert.equal(this.password.length, 64);
    assert.equal(this.isDemo, true);
    return demoUser;
  };

  try {
    const response = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
    const payload = await response.json();

    assert.equal(response.status, 200);
    assert.equal(lookupCount, 2);
    assert.ok(payload.token);
    assert.deepEqual(payload.user, {
      id: demoUser._id,
      name: demoUser.name,
      email: demoUser.email,
      income: demoUser.income,
      hasSetIncome: demoUser.hasSetIncome
    });
  } finally {
    User.findOne = originalFindOne;
    User.prototype.save = originalSave;
    if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemoMode;
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
    if (originalDemoEmail === undefined) delete process.env.DEMO_ACCOUNT_EMAIL;
    else process.env.DEMO_ACCOUNT_EMAIL = originalDemoEmail;
    if (originalMongoUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = originalMongoUri;
  }
});
