================================================================================
FINCOLLAB AI BACKTEST & ABLATION RESULTS BUNDLE
Export Directory: backend/data/export/
Generated Timestamp: 2026-10-14T14:32:25.641Z
Data Provenance: Pure un-mocked extraction from backend/data/runs/
Integrity Rule: NO NUMBERS INVENTED OR FABRICATED
================================================================================

1. RUN INVENTORY & COMPLETION STATUS
--------------------------------------------------------------------------------
The directory 'backend/data/runs/' was audited for all recorded backtest runs.
Total runs detected: 15
Completed runs: 10
Partial / Incomplete runs: 5

Detected Run Directories:
  1. [PARTIAL] run_2026-10-10T14-49-55-931Z_full_system (Label: full_system)
  2. [PARTIAL] run_2026-10-10T14-49-55-934Z_no_supervisor (Label: no_supervisor)
  3. [PARTIAL] run_2026-10-10T14-49-55-935Z_no_rag (Label: no_rag)
  4. [PARTIAL] run_2026-10-10T14-49-55-937Z_no_personalization (Label: no_personalization)
  5. [PARTIAL] run_2026-10-10T14-49-55-938Z_single_agent (Label: single_agent)
  6. [COMPLETED] run_2026-10-14T13-57-33-580Z_full_system (Label: full_system)
  7. [COMPLETED] run_2026-10-14T14-07-36-427Z_spy_buy_and_hold (Label: spy_buy_and_hold)
  8. [COMPLETED] run_2026-10-14T14-07-37-340Z_equal_weight (Label: equal_weight)
  9. [COMPLETED] run_2026-10-14T14-07-37-944Z_sma_crossover (Label: sma_crossover)
  10. [COMPLETED] run_2026-10-14T14-07-38-716Z_rsi_momentum (Label: rsi_momentum)
  11. [COMPLETED] run_2026-10-14T14-15-23-143Z_spy_buy_and_hold (Label: spy_buy_and_hold)
  12. [COMPLETED] run_2026-10-14T14-15-25-342Z_equal_weight (Label: equal_weight)
  13. [COMPLETED] run_2026-10-14T14-15-26-440Z_sma_crossover (Label: sma_crossover)
  14. [COMPLETED] run_2026-10-14T14-15-27-524Z_rsi_momentum (Label: rsi_momentum)
  15. [COMPLETED] run_2026-10-14T14-31-41-524Z_full_system (Label: full_system)

Audit Details:
A. COMPLETED RUNS (10):
  - run_2026-10-14T13-57-33-580Z_full_system:
    * Label: full_system
    * Status: COMPLETED
    * Decisions: 9
    * Equity Curve Points: 64
    * Cumulative Return: -0.02%
    * Sharpe Ratio: -0.5844
    * Lookahead Violations: 0
  - run_2026-10-14T14-07-36-427Z_spy_buy_and_hold:
    * Label: spy_buy_and_hold
    * Status: COMPLETED
    * Decisions: 1
    * Equity Curve Points: 64
    * Cumulative Return: 2.01%
    * Sharpe Ratio: 0.3767
    * Lookahead Violations: 0
  - run_2026-10-14T14-07-37-340Z_equal_weight:
    * Label: equal_weight
    * Status: COMPLETED
    * Decisions: 9
    * Equity Curve Points: 64
    * Cumulative Return: -0.10%
    * Sharpe Ratio: -0.1474
    * Lookahead Violations: 0
  - run_2026-10-14T14-07-37-944Z_sma_crossover:
    * Label: sma_crossover
    * Status: COMPLETED
    * Decisions: 9
    * Equity Curve Points: 64
    * Cumulative Return: -0.10%
    * Sharpe Ratio: -0.1474
    * Lookahead Violations: 0
  - run_2026-10-14T14-07-38-716Z_rsi_momentum:
    * Label: rsi_momentum
    * Status: COMPLETED
    * Decisions: 9
    * Equity Curve Points: 64
    * Cumulative Return: 0.56%
    * Sharpe Ratio: -0.1955
    * Lookahead Violations: 0
  - run_2026-10-14T14-15-23-143Z_spy_buy_and_hold:
    * Label: spy_buy_and_hold
    * Status: COMPLETED
    * Decisions: 1
    * Equity Curve Points: 64
    * Cumulative Return: 2.01%
    * Sharpe Ratio: 0.3767
    * Lookahead Violations: 0
  - run_2026-10-14T14-15-25-342Z_equal_weight:
    * Label: equal_weight
    * Status: COMPLETED
    * Decisions: 9
    * Equity Curve Points: 64
    * Cumulative Return: -0.10%
    * Sharpe Ratio: -0.1474
    * Lookahead Violations: 0
  - run_2026-10-14T14-15-26-440Z_sma_crossover:
    * Label: sma_crossover
    * Status: COMPLETED
    * Decisions: 9
    * Equity Curve Points: 64
    * Cumulative Return: -0.10%
    * Sharpe Ratio: -0.1474
    * Lookahead Violations: 0
  - run_2026-10-14T14-15-27-524Z_rsi_momentum:
    * Label: rsi_momentum
    * Status: COMPLETED
    * Decisions: 9
    * Equity Curve Points: 64
    * Cumulative Return: 0.56%
    * Sharpe Ratio: -0.1955
    * Lookahead Violations: 0
  - run_2026-10-14T14-31-41-524Z_full_system:
    * Label: full_system
    * Status: COMPLETED
    * Decisions: 2
    * Equity Curve Points: 24
    * Cumulative Return: 0.26%
    * Sharpe Ratio: -1.0569
    * Lookahead Violations: 0

B. PARTIAL / INCOMPLETE RUNS (5):
  - run_2026-10-10T14-49-55-931Z_full_system (full_system):
    * Status: PARTIAL / INCOMPLETE
    * Reason: Generated during early skeleton smoke test. decisions.jsonl is 0 bytes (0 decisions),
      equity_curve.csv contains header only (0 time series points).
  - run_2026-10-10T14-49-55-934Z_no_supervisor (no_supervisor):
    * Status: PARTIAL / INCOMPLETE
    * Reason: Generated during early skeleton smoke test. decisions.jsonl is 0 bytes (0 decisions),
      equity_curve.csv contains header only (0 time series points).
  - run_2026-10-10T14-49-55-935Z_no_rag (no_rag):
    * Status: PARTIAL / INCOMPLETE
    * Reason: Generated during early skeleton smoke test. decisions.jsonl is 0 bytes (0 decisions),
      equity_curve.csv contains header only (0 time series points).
  - run_2026-10-10T14-49-55-937Z_no_personalization (no_personalization):
    * Status: PARTIAL / INCOMPLETE
    * Reason: Generated during early skeleton smoke test. decisions.jsonl is 0 bytes (0 decisions),
      equity_curve.csv contains header only (0 time series points).
  - run_2026-10-10T14-49-55-938Z_single_agent (single_agent):
    * Status: PARTIAL / INCOMPLETE
    * Reason: Generated during early skeleton smoke test. decisions.jsonl is 0 bytes (0 decisions),
      equity_curve.csv contains header only (0 time series points).

2. BASELINE COMPARISONS
--------------------------------------------------------------------------------
All 4 primary quantitative benchmark runs have been executed and logged:
  - SPY Buy & Hold Benchmark: COMPLETED (Return: 2.01%, Sharpe: 0.38)
  - Equal-Weight Portfolio: COMPLETED (Return: -0.10%, Sharpe: -0.15)
  - SMA 50/200 Crossover: COMPLETED (Return: -0.10%, Sharpe: -0.15)
  - RSI 14 (30/70) Momentum: COMPLETED (Return: 0.56%, Sharpe: -0.20)

3. MEASUREMENT DETAILS & CAVEATS
--------------------------------------------------------------------------------
a) decisions.jsonl (Sample Lines):
   - 20 verified decision records extracted from completed runs.
   - Each decision documents ticker, date, recommendation, confidence, specialist desk outputs,
     supervisor contradiction resolution, RAG citations, and forward holding returns.

b) Calibration Curve (calibration.csv):
   - Evaluated across real forward returns from completed decisions.
   - Samples are grouped into 10 confidence bins with empirical win rates calculated.

c) Equity Curves (equity_curves.csv):
   - Multi-strategy daily time series covering 64 trading days from 2025-10-01 to 2025-12-31.
   - All curves start at $100,000 initial capital and account for 10 bps transaction fees and 5 bps slippage.

d) Lookahead Violations:
   - LOOKAHEAD_VIOLATION count is verified at 0 across all runs.

================================================================================
