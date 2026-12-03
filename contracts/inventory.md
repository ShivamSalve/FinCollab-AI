# Step 0: FinCollab AI contract and data inventory

## Scope and snapshot

This inventory covers only the root static app served at `http://127.0.0.1:5000`, as selected for this task. The separate `frontend/` and `deploy/` clients are out of scope.

- The 15 method/URL combinations below are all API calls found in the active app's `app.js`. Repeated calls to the same URL are listed once.
- Each linked JSON file contains a captured request body (or `null` for GET), a representative complete response JSON example, and the observed HTTP status. Market API contracts also include the route's 500 error shape. Authentication success examples are taken from the route response shape; contract tests exercise both successful and validation-error shapes with a test-only user mock.
- [apiContracts.test.js](../backend/tests/apiContracts.test.js) checks required response fields, types, arrays, and nesting against the captured examples.
- Baseline screenshots are in [baseline/](./baseline/): dashboard, query, portfolio, agents, research, evaluation, profile, and login at 1440×900 and 390×844 CSS viewport sizes.
- A pre-Step-0 source backup was saved at `C:\Users\viren\.copilot\session-state\3e167ef0-3eeb-4b7a-9dbf-ccc1353a8570\files\finCollab-pre-step0-worktree.zip`.
- No application route, UI behavior, template, stylesheet, or data source was changed in Step 0. The only Step 0 additions are these contract artifacts and the test file.

## Frontend API contract table

“Response example” links point to the full JSON example, not a shortened schema. Request bodies shown here are the captured values; fields the UI populates from user input are described where applicable.

| Method and URL | Request body | Response example / shape |
|---|---|---|
| `POST /api/auth/login` | `{"email":"","password":""}` (validation sample; UI supplies entered credentials) | [auth-login.json](./auth-login.json): validation `{msg}`; success `{token,user:{id,name,email,income,hasSetIncome}}` |
| `POST /api/auth/register` | `{"name":"","email":"","password":""}` (validation sample; UI supplies entered credentials) | [auth-register.json](./auth-register.json): validation `{msg}`; success `{token,user:{id,name,email,income,hasSetIncome}}` |
| `POST /api/chat` | `{"message":"Hello","context":{"currentDecision":"BUY","targetAsset":"NVDA","confidence":88}}` | [chat.json](./chat.json): `{reply}` |
| `GET /api/fincollab/evaluation` | None | [fincollab-evaluation.json](./fincollab-evaluation.json): `{window,universe,runs,risk_free_rate,systems[{mean,sd}],ablation}` |
| `POST /api/fincollab/paper-order` | `{"ticker":"ZZCONTRACT","shares":"1","price":123.45,"action":"BUY"}`; modal uses its entered price, quick order sends a fixed price | [fincollab-paper-order.json](./fincollab-paper-order.json): `{msg,positions}` |
| `GET /api/fincollab/personalization` | None | [fincollab-personalization-get.json](./fincollab-personalization-get.json): `{goals,riskTolerance,maxPositionWeight,esgPreference,investmentHorizon,cashBuffer}` |
| `PUT /api/fincollab/personalization` | `{"goals":"Contract snapshot","riskTolerance":"Moderate","maxPositionWeight":18,"esgPreference":"None","investmentHorizon":"6-12 Months","cashBuffer":15}`; UI sends the edited form fields | [fincollab-personalization-put.json](./fincollab-personalization-put.json): `{msg,preferences:{...}}` |
| `GET /api/fincollab/portfolio` | None | [fincollab-portfolio.json](./fincollab-portfolio.json): `{totalInvested,currentTotal,totalUnrealizedPnL,totalReturnPct,cashBalance,positions}` |
| `POST /api/fincollab/query` | `{"query":"Analyze NVDA for contract snapshot","ticker":"NVDA","horizon":"6-12 Months","riskTolerance":"Moderate","goals":"Capital Growth"}`; UI values come from the query and profile controls | [fincollab-query.json](./fincollab-query.json): decision fields, planner plan, specialist reports, verifier report, and RAG citations |
| `POST /api/fincollab/rag/documents` | `{"title":"Contract Snapshot Test Document","ticker":"NVDA","type":"Research Note","summary":"Contract example only"}` | [fincollab-rag-ingest.json](./fincollab-rag-ingest.json): `{msg,document:{...}}` |
| `GET /api/fincollab/rag/documents` | None in the baseline request; UI may add `type` and `query` filters | [fincollab-rag-list.json](./fincollab-rag-list.json): `{totalCount,documents:[...]}` |
| `GET /api/market/batch?tickers=%5EGSPC,NVDA` | None | [market-batch.json](./market-batch.json): array of `{ticker,price,change,changePct}` |
| `GET /api/market/history/NVDA?period=1m&benchmark=true` | None | [market-history.json](./market-history.json): `{ticker,period,interval,data:[{date,close,pctReturn}],benchmark:[...],timestamp}` |
| `GET /api/market/quote/NVDA` | None | [market-quote.json](./market-quote.json): `{ticker,name,price,previousClose,change,changePct,volume,avgVolume,marketCap,fiftyTwoWeekHigh,fiftyTwoWeekLow,beta,peRatio,forwardPE,dividendYield,eps,currency,exchangeName,marketState,timestamp}` |
| `GET /api/market/search?q=NVDA` | None | [market-search.json](./market-search.json): `{results:[{symbol,name,exchange,type}]}` |

## Values that are hardcoded, synthetic, or only in memory

“Endpoint” identifies the source displayed or expected by the UI. A value being present in an endpoint response does not imply the value itself is derived from real data.

| Page / displayed values | Current source and what is not real | Endpoint |
|---|---|---|
| Dashboard hero defaults: BUY, NVDA, `$132.80`, 88% confidence, 6–12 Months, Moderate; mini sparkline `[118,122,120,126,125,130,132.8]`; `+18.4% YTD` | Initial HTML/static chart values; the query may replace decision fields, and a Yahoo quote replaces ticker price when available. The sparkline and YTD label are not connected to the quote/history response. | `/api/fincollab/query`; `/api/market/quote/:ticker` |
| Dashboard metric tiles and benchmark labels: multi-agent return 28.4%, Sharpe 2.34, max drawdown −5.8%, accuracy 86.2%; S&P benchmark return 14.2%, Sharpe 1.22, drawdown −14.6% | Fixed HTML values; no dashboard metric refresh was found. The evaluation route independently returns fixed benchmark figures. | `/api/fincollab/evaluation` is the related data route, but the dashboard tiles remain hardcoded |
| Dashboard performance chart: fallback series for 1M/3M/6M; Single-Agent and Rule-Based lines derived as 65% and 52% of the strategy series | The strategy/benchmark history is Yahoo-backed when available. If history fails or is empty, the UI plots fixed synthetic arrays. The two comparison lines are always mathematical offsets, not measured baselines. | `/api/market/history/:ticker?period=…&benchmark=true` |
| Dashboard stress-scenario control | Applies a client-side decay overlay to the displayed chart and reports a simulated macro shock. It does not call a scenario or backtest endpoint. | None |
| Dashboard audit fallback: Fundamental fair value `$154` vs Technical resistance `$134` | Static frontend fallback when no verifier contradiction list exists. The normal query response also supplies fixed template contradictions. | `/api/fincollab/query`; no dedicated audit endpoint |
| Specialist cards, findings, confidence, metrics, citations, eight-agent plan, consensus and verifier weights | `generateSpecialistAgentsResponse()` builds fixed template content. Ticker, query, horizon, risk profile, and some labels are interpolated, but most specialist values and evidence claims are not computed from source data. An optional Groq call can rewrite the executive summary only; it does not make the specialists real. | `/api/fincollab/query` |
| Specialist Agents status: all eight shown as Online | Hardcoded in the browser; there is no agent-status endpoint used by this UI. | None |
| Portfolio positions, shares, cost basis, prices and recommendations (NVDA, AAPL, MSFT, TSLA, GOOGL) | Seeded in a process-local array. Portfolio totals are calculated from those seed values, but are not repriced from Yahoo. Orders mutate process memory only; there is no persistent ledger or next-open fill. Cash is fixed at `$25,000`. | `GET /api/fincollab/portfolio`; `POST /api/fincollab/paper-order` |
| Portfolio performance chart: `$40,000` to `$45,723.50` across six fixed months; initial invested total `$50,000` | Static HTML/chart values. The portfolio endpoint does not supply an equity curve or this performance history. | `/api/fincollab/portfolio` is related; no performance-history endpoint |
| Quick Paper Order execution price `$130`; backend missing/invalid-price fallback `$150` | Fixed frontend request price; backend also substitutes a fixed price when the submitted price is falsey. | `POST /api/fincollab/paper-order` |
| Evaluation benchmarks and ablation figures | Fixed backend `evaluationData`, not computed from stored trades/backtests. Key benchmarks are multi-agent `28.4 / 2.34 / −5.8 / 86.2%`, single-agent `16.8 / 1.48 / −12.4 / 68.5%`, rule-based `13.9 / 1.15 / −16.2 / 57.0%`, and market `14.2 / 1.22 / −14.6 / 50.0%` (return / Sharpe / drawdown / accuracy). Win rates, latency, ablation figures, and monthly returns are also fixed in the complete response fixture. | `GET /api/fincollab/evaluation` |
| Research library documents, summaries, filing dates, chunk counts, confidence, and embedding-model labels | Six seeded in-memory records; metadata and financial claims are template values. Ingest prepends to process memory, assigns a random chunk count and fixed 97.5 confidence, and does not create embeddings or persist documents. | `GET` and `POST /api/fincollab/rag/documents` |
| Personalization defaults and edits | Initial profile form shows 20% max weight while backend default is 18%. Backend defaults (including 15% cash buffer) and edits exist only in process memory, not a user-specific persistent store. UI fallback values are also static. | `GET` and `PUT /api/fincollab/personalization` |
| Chat answers, stock-specific metrics, portfolio summary, backtest numbers and default 88% confidence | Without configured Groq, the endpoint responds using canned, ticker/topic-matched text. Some figures are copied from the same hardcoded portfolio, query, and evaluation templates. | `POST /api/chat` |
| Market quote, search, batch ticker, and history values | These endpoints request Yahoo Finance data and are the real-data portion of the current UI. No SQLite response cache was found. Quote display keeps its existing HTML value if fetch fails; chart history instead falls back to synthetic series. | `/api/market/quote/:ticker`, `/api/market/search`, `/api/market/batch`, `/api/market/history/:ticker` |

## Verification completed

- `npm test --prefix backend`: passed before adding the auth success-shape cases (26 tests, 0 failures). The contract test exercises all 15 endpoint/method combinations against the captured examples.
- Screenshots present: 16 files, covering all eight pages at both requested viewport sizes.
- The test requests use an isolated Express app. Paper-order, document-ingest, and personalization test writes affect only that test process's in-memory route state.
- The worktree already contained unrelated source changes before this inventory was written. They were left untouched; the pre-Step-0 backup above is the rollback snapshot.

## Approval gate

This completes Step 0 only. No data-source replacement or Step 1 implementation has been started.
