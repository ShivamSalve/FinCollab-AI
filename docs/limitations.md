# Backtest Limitations & Data Provenance

## 1. LLM Pretraining Leakage
**Risk:** The chosen language model (Llama 3.3 via Groq) has a training cutoff date. If the backtest window overlaps or falls entirely before the model's training cutoff, the model possesses parametric knowledge of the "future" events. This violates the strict out-of-sample assumption.
**Mitigation:** 
- The backtest configuration records the LLM's stated training cutoff. 
- A warning is generated when the test window overlaps this date.
- For pristine evaluation, test windows should ideally start *after* the model release date.

## 2. Survivorship Bias
**Risk:** The default ticker universe consists of highly liquid, currently successful large-cap tech stocks (AAPL, MSFT, NVDA). Companies that went bankrupt or were delisted during the backtest window are not included, artificially inflating the baseline metrics.
**Mitigation:** The universe configuration supports custom ticker arrays, allowing the inclusion of delisted entities where data is available.

## 3. Execution & Transaction Cost Assumptions
**Risk:** The backtest assumes execution at the *next bar's open*. It applies a flat transaction cost (default 10 bps) and slippage (default 5 bps). In extreme volatility, slippage can be highly non-linear, and open prices can gap significantly beyond the simulated slippage.
**Mitigation:** Slippage and transaction costs are fully configurable in the `config.json` for sensitivity analysis.

## 4. Short Test Windows
**Risk:** Financial markets undergo diverse regimes (e.g., ZIRP vs high-rate environments). A short 3-month or 1-year test window may not reflect the multi-agent system's robustness across varied macroeconomic conditions.
**Mitigation:** The engine supports multi-year windows and includes the `Scenario Analysis` agent specifically designed to evaluate resilience across shifting macroeconomic states.
