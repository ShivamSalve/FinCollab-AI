# Backtest results

Run `node .\run_results.js` from this directory to execute five runs each of:

- FinCollab AI full system
- Single-agent LLM
- Rule-based SMA crossover + RSI-14
- Buy-and-hold SPY

The script writes each run's `metrics.json`, `equity_curve.csv`, and `decisions.jsonl` under `data\runs\`, then derives `..\frontend\public\results.json` and `..\frontend\public\daily_values.json` from those outputs. It uses the model configured by `GROQ_MODEL` (default `openai/gpt-oss-120b`) and sets the Sharpe risk-free rate to 4% annualized. Repeats use the same seed (`42`) for deterministic repeatability; a zero SD means identical measured outputs, not independent-run uncertainty. Groq cache-only mode is enabled by default to prevent unexpected provider calls.

The combined rule baseline buys only when SMA-50/200 and RSI-14 (<30) both signal BUY, sells only when both signal SELL (RSI-14 >70), and otherwise holds. It uses the same transaction-cost and slippage settings as the backtests. Buy-and-hold classification accuracy and F1 are not applicable.

Existing cached completions may be used; if a required completion is absent, the strict LLM caller aborts rather than substituting a result. Historical market bars are fetched from Yahoo Finance. If the requested end date is not a trading day, the daily chart carries the last observed market close forward to the window boundary and records the last actual trading date separately. Database persistence is skipped by this results runner; all run artifacts are saved locally.

After runs have been saved, regenerate the summary files without re-running backtests or making network requests with `node .\run_results.js --aggregate-existing`. The aggregator selects the latest saved replicate set and calculates arithmetic means and sample SDs from the per-run metrics and daily equity files.
