const express = require('express');
const router = express.Router();
const path = require('path');
const AgentRun = require('../models/AgentRun');
const AgentJob = require('../models/AgentJob');
const { computeMarketData, enqueueAgentJob } = require('../engine/agentWorker');
const { runMultiAgentConsensus, MODEL_NAME } = require('../engine/orchestrator');
const { applyPositionCap } = require('../engine/decisionPolicy');
const ADVISORY_MODEL = process.env.GROQ_ADVISORY_MODEL || 'llama-3.3-70b-versatile';

// In-memory paper portfolio positions
let paperPositions = [
  { id: 'pos-1', ticker: 'NVDA', name: 'NVIDIA Corporation', shares: 45, avgBuyPrice: 118.50, currentPrice: 132.80, changePct: 12.07, marketValue: 5976.00, unrealizedPnL: 643.50, status: 'Active', recommendation: 'BUY' },
  { id: 'pos-2', ticker: 'AAPL', name: 'Apple Inc.', shares: 60, avgBuyPrice: 215.20, currentPrice: 224.10, changePct: 4.14, marketValue: 13446.00, unrealizedPnL: 534.00, status: 'Active', recommendation: 'HOLD' },
  { id: 'pos-3', ticker: 'MSFT', name: 'Microsoft Corporation', shares: 30, avgBuyPrice: 430.00, currentPrice: 448.25, changePct: 4.24, marketValue: 13447.50, unrealizedPnL: 547.50, status: 'Active', recommendation: 'BUY' },
  { id: 'pos-4', ticker: 'TSLA', name: 'Tesla, Inc.', shares: 25, avgBuyPrice: 245.80, currentPrice: 228.40, changePct: -7.08, marketValue: 5710.00, unrealizedPnL: -435.00, status: 'Active', recommendation: 'SELL' },
  { id: 'pos-5', ticker: 'GOOGL', name: 'Alphabet Inc.', shares: 40, avgBuyPrice: 168.10, currentPrice: 178.60, changePct: 6.25, marketValue: 7144.00, unrealizedPnL: 420.00, status: 'Active', recommendation: 'BUY' }
];

// Ingested RAG Knowledge Base Documents
let ragDocuments = [
  { id: 'doc-1', title: 'NVIDIA Form 10-K Annual Report (FY 2025/2026)', ticker: 'NVDA', type: 'SEC 10-K Filing', source: 'SEC EDGAR', date: '2026-02-28', chunks: 1420, embeddingModel: 'text-embedding-3-large', confidence: 99.2, summary: 'Comprehensive annual financial disclosures, Data Center segment revenue breakdown (+112% YoY), Blackwell architecture GPU gross margins (74.8%), and supply chain dependencies on TSMC CoWoS packaging.' },
  { id: 'doc-2', title: 'Apple Inc. Q1 2026 Earnings Call Transcript', ticker: 'AAPL', type: 'Earnings Transcript', source: 'Investor Relations', date: '2026-02-01', chunks: 680, embeddingModel: 'text-embedding-3-large', confidence: 98.6, summary: 'CEO and CFO commentary on Apple Intelligence adoption, Services gross margins reaching 73.2%, Greater China iPhone demand inflection, and $25B share repurchase program.' },
  { id: 'doc-3', title: 'Federal Open Market Committee (FOMC) Monetary Policy Statement', ticker: 'MACRO', type: 'Monetary Policy', source: 'Federal Reserve', date: '2026-03-18', chunks: 310, embeddingModel: 'text-embedding-3-large', confidence: 99.7, summary: 'Policy benchmark rate decision (4.25%-4.50%), revised Summary of Economic Projections (SEP), PCE inflation forecast at 2.4%, and qualitative signaling on quantitative tightening (QT) tapering schedule.' },
  { id: 'doc-4', title: 'Global Semiconductor & AI Infrastructure Equity Research', ticker: 'SEMI', type: 'Equity Research', source: 'Goldman Sachs Investment Research', date: '2026-03-05', chunks: 940, embeddingModel: 'text-embedding-3-large', confidence: 96.8, summary: 'Hyperscaler capex projections for Microsoft, Google, Meta, and Amazon reaching $240B aggregate. Custom silicon ASIC vs commercial GPU market share forecasts through 2028.' },
  { id: 'doc-5', title: 'Microsoft Corporation Form 10-Q Quarterly Report', ticker: 'MSFT', type: 'SEC 10-Q Filing', source: 'SEC EDGAR', date: '2026-01-25', chunks: 890, embeddingModel: 'text-embedding-3-large', confidence: 98.9, summary: 'Azure cloud growth acceleration (+29% constant currency), commercial cloud remaining performance obligations (RPO) reaching $268B, and AI revenue contribution disclosures.' },
  { id: 'doc-6', title: 'Automotive EV Price War & Margin Sensitivity Study', ticker: 'TSLA', type: 'Industry Research', source: 'Morgan Stanley Research', date: '2026-02-14', chunks: 520, embeddingModel: 'text-embedding-3-large', confidence: 95.4, summary: 'Full Self-Driving (FSD) v13 monetization curves, automotive gross margins ex-regulatory credits declining to 14.1%, and Robotaxi cybercab timeline risk factors.' }
];

// Personalization default state
// SINGLE SOURCE OF TRUTH: maxPositionWeight is used by:
//   - Portfolio Decision Agent (specialists.portfolio.metrics 'Max Single-Stock Cap')
//   - Risk Assessment Agent (specialists.risk.keyFindings 'capped under X%')
//   - Frontend Active Personalization panel (reads /api/fincollab/personalization)
let userPreferences = {
  goals: 'Long-term Capital Growth & Tech Outperformance',
  riskTolerance: 'Moderate-Aggressive',
  maxPositionWeight: 18, // 18% — canonical risk cap; do NOT hardcode a different value elsewhere
  esgPreference: 'Low Carbon / Clean Energy Preference',
  investmentHorizon: '6-12 Months',
  cashBuffer: 15
};

// Helper: Generates realistic multi-agent response for a given stock query
function generateSpecialistAgentsResponse(ticker, query, risk, horizon, goals) {
  const t = (ticker || 'NVDA').toUpperCase();
  
  return {
    query,
    ticker: t,
    timestamp: new Date().toISOString(),
    recommendation: t === 'TSLA' ? 'HOLD' : 'BUY',
    confidence: t === 'NVDA' ? 88 : t === 'AAPL' ? 84 : 81,
    riskLevel: risk || 'Moderate',
    horizon: horizon || '6-12 Months',
    goals: goals || 'Capital Appreciation',
    executiveSummary: `Multi-agent synthesis for ${t} indicates a favorable risk-reward asymmetric upside over a ${horizon || '6-12 month'} horizon. Fundamental cash generation remains resilient with DCF margin of safety. While technical momentum exhibits short-term consolidation near the 50 DMA, scenario stress-testing shows adequate buffer against an elevated rate regime.`,
    
    // Planner/Coordinator decomposition
    plannerPlan: {
      decomposedSubtasks: [
        `Retrieve real-time order-book, price distribution, and liquidity metrics for ${t}`,
        `Parse latest 10-K/10-Q filings for revenue trajectory, gross margins, and debt obligations`,
        `Execute momentum oscillators (RSI, MACD) and moving average confluence analysis`,
        `Synthesize macro sentiment polarity across 48 recent financial press articles and earnings call transcripts`,
        `Compute Value-at-Risk (VaR 95%), sector correlation, and tail-risk volatility sensitivity`,
        `Simulate stress scenarios (PCE inflation shock +50bps, Fed policy delay, supply chain disruption)`,
        `Reconcile agent outputs through Supervisor/Verifier credibility-weighting layer`
      ],
      selectedAgents: ['Market Data', 'Fundamental', 'Technical', 'News/Sentiment', 'Risk', 'Portfolio Decision', 'Financial Q&A', 'Scenario Analysis']
    },

    // 8 Specialist Agents
    specialists: {
      marketData: {
        agentName: 'Market Data Agent',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>',
        verdict: 'Bullish Liquidity',
        confidence: 94,
        keyFindings: `${t} trading volume is +22% above 30-day average. Bid-ask spread tight at $0.02. Free-float institutional ownership stands at 73.4%.`,
        metrics: [
          { label: 'Current Price', value: t === 'NVDA' ? '$132.80' : t === 'AAPL' ? '$224.10' : '$448.25' },
          { label: '52-Week Range', value: t === 'NVDA' ? '$86.50 - $140.75' : '$164.00 - $237.20' },
          { label: 'Beta (3Y Monthly)', value: '1.42' },
          { label: 'Average Daily Vol', value: '48.2M shares' }
        ],
        evidenceSources: ['Bloomberg B-PIPE Feed', 'NASDAQ Consolidated Tape', 'SEC Form 4 Filings'],
        assumptions: 'Assumes continuous institutional liquidity and normal market order routing.',
        riskFactors: 'High intraday gamma sensitivity near monthly option expiry dates.'
      },
      fundamental: {
        agentName: 'Fundamental Analysis Agent',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>',
        verdict: 'Undervalued on DCF',
        confidence: 91,
        keyFindings: `TTM revenue growth of +84% YoY with gross margins exceeding 74%. Free Cash Flow conversion rate at 51%, providing strong capital deployment optionality.`,
        metrics: [
          { label: 'Forward P/E', value: '31.4x' },
          { label: 'EV / EBITDA', value: '24.8x' },
          { label: 'FCF Yield', value: '3.6%' },
          { label: 'DCF Intrinsic Fair Value', value: t === 'NVDA' ? '$154.00' : t === 'AAPL' ? '$245.00' : '$490.00' }
        ],
        evidenceSources: [`Form 10-K Item 7 (MD&A)`, 'Q4 Segment Revenue Disclosures', 'Audited Financial Statements'],
        assumptions: 'Assumes baseline revenue CAGR of 28% through FY2028 with 68% terminal gross margins.',
        riskFactors: 'Potential customer capex digestion cycle in 2H 2026.'
      },
      technical: {
        agentName: 'Technical Analysis Agent',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>',
        verdict: 'Consolidation near Support',
        confidence: 82,
        keyFindings: `RSI is neutral at 54.2. Price is testing the rising 50-day EMA ($128.40) with positive MACD histogram divergence signaling bullish continuation.`,
        metrics: [
          { label: 'RSI (14-Day)', value: '54.2 (Neutral)' },
          { label: 'MACD Signal', value: '+1.42 (Bullish Crossover)' },
          { label: '50-DMA Support', value: '$128.40' },
          { label: '200-DMA Major Base', value: '$112.10' }
        ],
        evidenceSources: ['Daily & Weekly OHLCV Candlestick Data', 'Volume Profile (VPVR)', 'Fibonacci Retracement 0.618'],
        assumptions: 'Assumes $126.00 breakout support holds on closing basis.',
        riskFactors: 'Failure to hold 50-DMA may trigger mean-reversion toward 200-DMA base.'
      },
      newsSentiment: {
        agentName: 'News & Sentiment Agent',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>',
        verdict: 'Strong Positive Polarity (+0.74)',
        confidence: 87,
        // BUG FIX: 42 total articles; 39 carry analyst ratings (34 Buy, 5 Hold, 0 Sell);
        //          3 are neutral wire dispatches with no rating (excluded from consensus count).
        keyFindings: `Scanned 42 financial publications and social sentiment signals. Of these, 39 carried analyst ratings: 34 Buy, 5 Hold, 0 Sell (3 articles were neutral wire dispatches excluded from consensus). Earnings call sentiment polarity positive at +0.74.`,
        metrics: [
          { label: 'NLP Polarity Index', value: '+0.74 / 1.0' },
          { label: 'Analyst Consensus', value: 'Strong Buy (4.8/5)' },
          { label: 'Media Mention Momentum', value: '+18% WoW' },
          { label: 'Articles Scanned / Rated', value: '42 / 39' }
        ],
        evidenceSources: ['Reuters Financial Wire', 'Seeking Alpha Transcripts', 'FactSet Consensus Revisions'],
        assumptions: 'NLP model removes promotional retail bias and weights tier-1 financial publications higher.',
        riskFactors: 'Headwinds from regulatory antitrust review coverage in EU / US DOJ.'
      },
      risk: {
        agentName: 'Risk Assessment Agent',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
        verdict: 'Acceptable Risk-Reward Asymmetry',
        confidence: 89,
        // Risk cap string is derived from userPreferences.maxPositionWeight for consistency
        keyFindings: `1-day 95% Value at Risk (VaR) calculated at -2.85%. Downside semi-variance is controlled. Sector concentration risk within limits if allocation capped under ${userPreferences.maxPositionWeight}%.`,
        metrics: [
          { label: 'Parametric VaR (95%)', value: '-2.85% / day' },
          { label: 'Conditional VaR (CVaR)', value: '-4.12%' },
          { label: 'Downside Volatility', value: '18.4%' },
          { label: 'Portfolio Beta Impact', value: '+0.12' }
        ],
        evidenceSources: ['Historical Variance-Covariance Matrix (5Y)', 'GARCH (1,1) Volatility Model', 'Monte Carlo 10,000 Runs'],
        assumptions: 'Assumes standard market liquidity during tail-risk distribution events.',
        riskFactors: 'Geopolitical concentration of advanced packaging supply chain.'
      },
      portfolio: {
        agentName: 'Portfolio Decision Agent',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
        verdict: 'Overweight Allocation (+3.5%)',
        confidence: 86,
        keyFindings: `Optimal target weight in diversified tech portfolio is 12.5% (current paper position 9.0%). Rebalancing requires an incremental purchase of 15 shares. Max single-stock exposure constrained at ${userPreferences.maxPositionWeight}% per risk policy.`,
        metrics: [
          { label: 'Current Allocation', value: '9.0%' },
          { label: 'Target Model Weight', value: '12.5%' },
          { label: 'Sharpe Contribution', value: '+0.28' },
          // Reads live from userPreferences — no hardcoded value here
          { label: 'Max Single-Stock Cap', value: `${userPreferences.maxPositionWeight}.0%` }
        ],
        evidenceSources: ['Black-Litterman Asset Allocation Model', 'Mean-Variance Efficient Frontier', 'User Personalization Constraints'],
        assumptions: 'Rebalances within user-specified risk tolerance and liquidity constraints.',
        riskFactors: 'Tracking error vs benchmark during non-tech market rotation.'
      },
      qa: {
        agentName: 'Financial Q&A Specialist',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
        verdict: 'Synthesized Advisory Answer',
        confidence: 92,
        keyFindings: `Direct Answer: Given your ${goals || 'long-term growth'} goal and ${risk || 'moderate'} profile, accumulating ${t} on dips towards support represents an optimal risk-adjusted thesis supported by both DCF fair value and hyperscaler capex growth.`,
        metrics: [
          { label: 'Query Match Score', value: '96.5%' },
          { label: 'Factual Grounding', value: '100% RAG Verified' },
          { label: 'Regulatory Compliance', value: 'Academic / Non-Custodial' }
        ],
        evidenceSources: ['Form 10-K Disclosures', 'Hyperscaler Capex Guidance', 'Academic Multi-Agent Consensus Framework'],
        assumptions: 'Assumes investor maintains at least 6-month holding period to ride through cyclical volatility.',
        riskFactors: 'Not financial advice; paper simulation only.'
      },
      scenario: {
        agentName: 'Scenario Analysis Agent',
        icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><line x1="6" y1="9" x2="6" y2="21"/></svg>',
        // BUG FIX: Only Shock 2 (Capex Boom) is positive; Shocks 1 & 3 are drawdowns.
        //          "Resilient" threshold = positive P&L outcome. Count = 1 of 3.
        verdict: 'Resilient in 1 of 3 Stress Scenarios',
        confidence: 85,
        keyFindings: `Stress-tested under 3 macro shocks: 1) Fed Rate Hike +50bps (Simulated P&L: -4.2% drawdown), 2) AI Hyperscaler Capex Surge +15% (Simulated P&L: +18.4% upside — sole resilient scenario), 3) Global Stagflation (Simulated P&L: -7.1% drawdown). Resilience Index 7.8/10 reflects strong upside capture despite 2 adverse scenarios.`,
        metrics: [
          { label: 'Shock 1: Rate Spike', value: '-4.2% Drawdown' },
          { label: 'Shock 2: Capex Boom', value: '+18.4% Upside' },
          { label: 'Shock 3: Stagflation', value: '-7.1% Drawdown' },
          { label: 'Resilience Index', value: '7.8 / 10' }
        ],
        evidenceSources: ['Historical Factor Stress Matrix (2008, 2020, 2022)', 'Macroeconomic Vector Autoregression (VAR)', 'Scenario Tree Simulation'],
        assumptions: 'Assumes historical asset-class covariance structures remain stable during shocks.',
        riskFactors: 'Extreme non-linear correlations during black-swan systemic events.'
      }
    },

    // Supervisor / Verifier Layer
    verifierReport: {
      supervisorName: 'Supervisor / Verifier Credibility Layer',
      consensusScore: 88,
      consistencyStatus: 'Reconciled with Minor Contradiction Resolved',
      flaggedContradictions: [
        {
          id: 'contra-1',
          severity: 'Moderate',
          agentsInvolved: ['Fundamental Agent', 'Technical Agent'],
          description: 'Fundamental Agent projects high long-term intrinsic target ($154), whereas Technical Agent warns of short-term 50-DMA overhead resistance ($134).',
          resolution: 'Supervisor Credibility-Weighted Synthesis: Stagger entry via Dollar-Cost-Averaging (50% position now, 50% on test of $128 support) to capture fundamental upside while respecting technical risk.',
          weightingApplied: 'Fundamental (40%), Technical (30%), Risk (30%)'
        },
        {
          id: 'contra-2',
          severity: 'Low',
          agentsInvolved: ['News/Sentiment Agent', 'Risk Assessment Agent'],
          description: 'Sentiment is heavily euphoric (+0.74), while Risk Agent notes elevated tail volatility (VaR -2.85%).',
          resolution: 'Supervisor adjusted maximum allocation cap from 15% down to 12.5% to guard against short-term headline reversals.',
          weightingApplied: 'Risk (60%), Sentiment (40%)'
        }
      ],
      credibilityWeights: [
        { agent: 'Fundamental', weight: '25%', empiricalAccuracy: '88.4%' },
        { agent: 'Risk Assessment', weight: '20%', empiricalAccuracy: '91.2%' },
        { agent: 'Technical', weight: '15%', empiricalAccuracy: '78.6%' },
        { agent: 'Market Data', weight: '15%', empiricalAccuracy: '94.0%' },
        { agent: 'Scenario Analysis', weight: '10%', empiricalAccuracy: '82.5%' },
        { agent: 'News & Sentiment', weight: '10%', empiricalAccuracy: '80.1%' },
        { agent: 'Portfolio Decision', weight: '5%', empiricalAccuracy: '86.0%' }
      ]
    },

    // Cited RAG Sources
    ragCitations: [
      { docId: 'doc-1', title: 'NVIDIA Form 10-K Annual Report (FY 2025/2026)', citation: 'SEC 10-K Item 7 (MD&A), Page 48: Data Center revenue grew to $47.5B', relevance: '99%' },
      { docId: 'doc-4', title: 'Global Semiconductor & AI Infrastructure Equity Research', citation: 'Goldman Sachs Note #402, Page 14: Hyperscaler capex multi-year cycle resilience', relevance: '96%' },
      { docId: 'doc-3', title: 'FOMC Monetary Policy Statement', citation: 'Fed Policy Statement Mar 2026: Benchmark interest rate steady at 4.25%-4.50%', relevance: '94%' }
    ]
  };
}

// ---------------------------------------------------------------------------
// ROUTES
// ---------------------------------------------------------------------------

// @route   POST /api/fincollab/query
// @desc    Orchestrates Planner/Coordinator, Specialist Agents, RAG, and Supervisor
router.post('/query', async (req, res) => {
  try {
    const { query, ticker, horizon, riskTolerance, goals } = req.body;
    if (!query && !ticker) {
      return res.status(400).json({ msg: 'Please provide a query or target asset symbol.' });
    }

    const extractedTicker = typeof query === 'string' ? query.match(/\b([A-Z]{2,5})\b/)?.[1] : null;
    const assetTicker = String(ticker || extractedTicker || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(assetTicker)) {
      return res.status(400).json({ msg: 'Specify a valid ticker symbol to run the analysis.' });
    }

    const currentDate = new Date().toISOString().slice(0, 10);
    const profile = {
      ...userPreferences,
      goals: goals || userPreferences.goals,
      riskTolerance: riskTolerance || userPreferences.riskTolerance,
      investmentHorizon: horizon || userPreferences.investmentHorizon
    };
    const retrievedDocs = ragDocuments.filter(doc =>
      doc.date <= currentDate &&
      (doc.ticker === assetTicker || doc.ticker === 'MACRO' || doc.ticker === 'SEMI')
    );
    const marketData = await computeMarketData(assetTicker, currentDate);
    const decision = await runMultiAgentConsensus(
      assetTicker,
      currentDate,
      marketData,
      retrievedDocs,
      profile,
      {},
      42,
      ADVISORY_MODEL
    );

    const maxPositionWeight = Number(profile.maxPositionWeight);
    const requestedWeight = decision.recommendation === 'BUY'
      ? (decision.confidence / 100) * maxPositionWeight
      : decision.recommendation === 'HOLD' ? 5 : 0;
    const capApplication = applyPositionCap(requestedWeight, maxPositionWeight);
    const agentLabels = {
      fundamental: 'Fundamental',
      technical: 'Technical',
      risk: 'Risk Assessment',
      scenario: 'Scenario Analysis'
    };
    const specialists = Object.fromEntries(
      Object.entries(decision.specialistOutputs).map(([key, output]) => [key, {
        agentName: agentLabels[key] || output.agent,
        verdict: output.verdict,
        confidence: output.score
      }])
    );
    const contradictionFlag = Number(decision.supervisorAudit.contradictionPenalty) > 0;
    const conflictingAgents = contradictionFlag
      ? [...new Set((decision.supervisorAudit.conflictTable || []).map(item => item.agent))]
      : [];
    const evidence = retrievedDocs.map(doc => ({
      title: doc.title,
      source: doc.source,
      date: doc.date,
      passage: doc.summary
    }));

    res.json({
      query: query || `Analysis of ${assetTicker}`,
      ticker: assetTicker,
      tickerPrice: marketData.currentPrice,
      recommendation: decision.recommendation,
      confidence: decision.confidence,
      riskLevel: profile.riskTolerance,
      horizon: profile.investmentHorizon,
      plannerPlan: { selectedAgents: Object.values(agentLabels) },
      specialists,
      verifierReport: {
        consensusScore: decision.confidence,
        contradictionFlag,
        flaggedContradictions: contradictionFlag
          ? [{ agentsInvolved: conflictingAgents.map(agent => agentLabels[agent] || agent) }]
          : []
      },
      capApplication,
      explainableEvidence: evidence
    });
  } catch (err) {
    console.error('FinCollab Query Error:', err);
    const unavailable = /GROQ_API_KEY|ABORT_RUN_FALLBACK_PROHIBITED|ABORT_RUN_CACHE_ONLY/.test(err.message);
    res.status(unavailable ? 503 : 500).json({
      msg: unavailable ? 'Live multi-agent analysis is unavailable.' : 'Failed to process financial decision query.',
      error: err.message
    });
  }
});

// @route   GET /api/fincollab/evaluation
// @desc    Returns backtest benchmarks (Multi-Agent vs Single-Agent vs Rule-Based) and ablation metrics
router.get('/evaluation', (req, res) => {
  res.sendFile(path.join(__dirname, '../../frontend/public/results.json'));
});

router.get('/model-info', (req, res) => {
  res.json({
    advisory: { name: ADVISORY_MODEL, provider: 'Groq' },
    backtest: { name: MODEL_NAME, provider: 'Groq' },
    marketData: 'yahoo-finance2',
    retrieval: 'In-memory store',
    execution: 'Paper-trading only'
  });
});

// @route   GET /api/fincollab/rag/documents
// @desc    Returns ingested financial documents for RAG library
router.get('/rag/documents', (req, res) => {
  const { query, type } = req.query;
  let docs = [...ragDocuments];

  if (query) {
    const q = query.toLowerCase();
    docs = docs.filter(d => d.title.toLowerCase().includes(q) || d.ticker.toLowerCase().includes(q) || d.summary.toLowerCase().includes(q));
  }

  if (type && type !== 'all') {
    docs = docs.filter(d => d.type.toLowerCase() === type.toLowerCase());
  }

  res.json({
    totalCount: docs.length,
    documents: docs
  });
});

// @route   POST /api/fincollab/rag/documents
// @desc    Upload / ingest new financial document into RAG store
router.post('/rag/documents', (req, res) => {
  const { title, ticker, type, source, summary } = req.body;
  if (!title || !ticker) {
    return res.status(400).json({ msg: 'Document title and ticker required' });
  }

  const newDoc = {
    id: `doc-${Date.now()}`,
    title,
    ticker: ticker.toUpperCase(),
    type: type || 'Research Note',
    source: source || 'Custom Upload',
    date: new Date().toISOString().split('T')[0],
    chunks: Math.floor(Math.random() * 400 + 150),
    embeddingModel: 'text-embedding-3-large',
    confidence: 97.5,
    summary: summary || 'User ingested document vectorized and indexed into FinCollab knowledge store.'
  };

  ragDocuments.unshift(newDoc);
  res.status(201).json({ msg: 'Document indexed successfully into RAG store', document: newDoc });
});

// @route   GET /api/fincollab/portfolio
// @desc    Returns paper-trading portfolio positions and summary metrics
router.get('/portfolio', (req, res) => {
  const totalInvested = paperPositions.reduce((sum, p) => sum + (p.shares * p.avgBuyPrice), 0);
  const currentTotal = paperPositions.reduce((sum, p) => sum + p.marketValue, 0);
  const totalUnrealizedPnL = currentTotal - totalInvested;
  const totalReturnPct = totalInvested > 0 ? ((totalUnrealizedPnL / totalInvested) * 100).toFixed(2) : 0;

  res.json({
    totalInvested,
    currentTotal,
    totalUnrealizedPnL,
    totalReturnPct,
    cashBalance: 25000.00,
    positions: paperPositions
  });
});

// @route   POST /api/fincollab/paper-order
// @desc    Executes a simulated paper order (Buy / Sell)
router.post('/paper-order', (req, res) => {
  const { ticker, shares, action, price } = req.body;
  if (!ticker || !shares || !action) {
    return res.status(400).json({ msg: 'Ticker, shares count, and action required' });
  }

  const sym = ticker.toUpperCase();
  const numShares = parseInt(shares);
  const execPrice = parseFloat(price) || 150.00;

  let existing = paperPositions.find(p => p.ticker === sym);

  if (action.toUpperCase() === 'BUY') {
    if (existing) {
      const totalCost = (existing.shares * existing.avgBuyPrice) + (numShares * execPrice);
      existing.shares += numShares;
      existing.avgBuyPrice = parseFloat((totalCost / existing.shares).toFixed(2));
      existing.marketValue = parseFloat((existing.shares * existing.currentPrice).toFixed(2));
      existing.unrealizedPnL = parseFloat((existing.marketValue - (existing.shares * existing.avgBuyPrice)).toFixed(2));
    } else {
      paperPositions.push({
        id: `pos-${Date.now()}`,
        ticker: sym,
        name: `${sym} Asset`,
        shares: numShares,
        avgBuyPrice: execPrice,
        currentPrice: execPrice,
        changePct: 0.0,
        marketValue: parseFloat((numShares * execPrice).toFixed(2)),
        unrealizedPnL: 0.0,
        status: 'Active',
        recommendation: 'BUY'
      });
    }
  } else if (action.toUpperCase() === 'SELL') {
    if (!existing) {
      return res.status(400).json({ msg: `No existing position in ${sym} to sell.` });
    }
    if (numShares >= existing.shares) {
      paperPositions = paperPositions.filter(p => p.ticker !== sym);
    } else {
      existing.shares -= numShares;
      existing.marketValue = parseFloat((existing.shares * existing.currentPrice).toFixed(2));
      existing.unrealizedPnL = parseFloat((existing.marketValue - (existing.shares * existing.avgBuyPrice)).toFixed(2));
    }
  }

  res.json({
    msg: `Simulated paper ${action.toUpperCase()} order executed for ${numShares} shares of ${sym} at $${execPrice}.`,
    positions: paperPositions
  });
});

// @route   GET /api/fincollab/personalization
// @desc    Returns user investment goals, risk preferences, and portfolio constraints
router.get('/personalization', (req, res) => {
  res.json(userPreferences);
});

// @route   GET /api/fincollab/runs
// @desc    Lists persisted multi-agent decision runs
router.get('/runs', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const runs = await AgentRun.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('runId ticker asOf scenarioName status finalDecision createdAt');
    res.json({ totalCount: runs.length, runs });
  } catch (error) {
    res.status(500).json({ msg: 'Could not retrieve agent runs', error: error.message });
  }
});

// @route   GET /api/fincollab/runs/:runId
// @desc    Returns one persisted agent run and its execution trace
router.get('/runs/:runId', async (req, res) => {
  try {
    const run = await AgentRun.findOne({ runId: req.params.runId });
    if (!run) return res.status(404).json({ msg: 'Agent run not found' });
    res.json(run);
  } catch (error) {
    res.status(500).json({ msg: 'Could not retrieve agent run', error: error.message });
  }
});

// @route   POST /api/fincollab/jobs
// @desc    Queues an asynchronous multi-agent decision job
router.post('/jobs', async (req, res) => {
  try {
    const ticker = (req.body.ticker || '').trim().toUpperCase();
    const asOf = req.body.asOf;
    if (!ticker || !asOf) {
      return res.status(400).json({ msg: 'ticker and asOf are required' });
    }

    const job = await enqueueAgentJob({
      ticker,
      asOf,
      profile: req.body.profile || userPreferences,
      ablations: req.body.ablations || {}
    });
    res.status(202).json({
      jobId: job.jobId,
      status: job.status,
      statusUrl: `/api/fincollab/jobs/${job.jobId}`
    });
  } catch (error) {
    res.status(500).json({ msg: 'Could not queue agent job', error: error.message });
  }
});

// @route   GET /api/fincollab/jobs
// @desc    Lists queued and completed asynchronous agent jobs
router.get('/jobs', async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const jobs = await AgentJob.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('-profile');
    res.json({ totalCount: jobs.length, jobs });
  } catch (error) {
    res.status(500).json({ msg: 'Could not retrieve agent jobs', error: error.message });
  }
});

// @route   GET /api/fincollab/jobs/:jobId
// @desc    Returns current status and result for an asynchronous agent job
router.get('/jobs/:jobId', async (req, res) => {
  try {
    const job = await AgentJob.findOne({ jobId: req.params.jobId });
    if (!job) return res.status(404).json({ msg: 'Agent job not found' });
    res.json(job);
  } catch (error) {
    res.status(500).json({ msg: 'Could not retrieve agent job', error: error.message });
  }
});

// @route   PUT /api/fincollab/personalization
// @desc    Updates user investment goals, risk preferences, and portfolio constraints
router.put('/personalization', (req, res) => {
  const { goals, riskTolerance, maxPositionWeight, esgPreference, investmentHorizon, cashBuffer } = req.body;
  
  if (goals) userPreferences.goals = goals;
  if (riskTolerance) userPreferences.riskTolerance = riskTolerance;
  if (maxPositionWeight) userPreferences.maxPositionWeight = Number(maxPositionWeight);
  if (esgPreference) userPreferences.esgPreference = esgPreference;
  if (investmentHorizon) userPreferences.investmentHorizon = investmentHorizon;
  if (cashBuffer) userPreferences.cashBuffer = Number(cashBuffer);

  res.json({
    msg: 'Personalization profile updated successfully',
    preferences: userPreferences
  });
});

module.exports = router;
