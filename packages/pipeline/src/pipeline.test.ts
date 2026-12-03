import { describe, expect, it } from "vitest";
import { runPipeline } from "./pipeline";
import type { PipelineDependencies } from "./pipeline";

const makeDependencies = (): PipelineDependencies => ({
  coordinate: async () => ({
    tickers: ["NVDA"],
    horizon: "medium",
    goal: "capital growth",
    subtasks: [
      { agent: "fundamental", ticker: "NVDA" },
      { agent: "technical", ticker: "NVDA" },
      { agent: "macro", ticker: "NVDA" },
      { agent: "sentiment", ticker: "NVDA" },
    ],
  }),
  fetchContext: async (ticker, asOf, _policy) => ({
    ticker,
    asOf,
    market: { close: 100 },
    evidence: [{ id: "M:close", kind: "metric", name: "Close", value: 100, source: "computed" }],
    sentimentSnapshots: [],
  }),
  retrieveEvidence: async () => [
    { id: "C1", kind: "chunk", filingDate: "2025-01-01" },
    { id: "C2", kind: "chunk", filingDate: "2026-12-31" },
  ],
  runSpecialist: async (agent) => ({
    agent,
    verdict: "BUY",
    confidence: 0.9,
    key_metrics: [{ id: "M:close", name: "Close", value: 100, source: "computed" }],
    claims: [{ text: "Evidence-backed claim", evidence_id: "C1" }],
    risks: [],
  }),
  writeRationale: async ({ decision }) => `Computed decision: ${decision.decision}`,
  recordPaperDecision: async () => {},
  trace: async () => {},
});

describe("runPipeline", () => {
  it("uses only as-of evidence and skips sentiment when no historical snapshot exists", async () => {
    const deps = makeDependencies();
    const agents: string[] = [];
    let dataPolicy: { historical: boolean; allowYahooFundamentals: boolean } | undefined;
    const fetchContext = deps.fetchContext;
    deps.fetchContext = async (ticker, asOf, policy) => {
      dataPolicy = policy;
      return fetchContext(ticker, asOf, policy);
    };
    deps.runSpecialist = async (agent, input) => {
      agents.push(agent);
      if (input.evidence.some((item) => item.id === "C2")) {
        throw new Error("future evidence leaked");
      }
      return {
        agent,
        verdict: "BUY",
        confidence: 0.9,
        key_metrics: [{ id: "M:close", name: "Close", value: 100, source: "computed" }],
        claims: [{ text: "Evidence-backed claim", evidence_id: "C1" }],
        risks: [],
      };
    };

    const result = await runPipeline(
      "Analyze NVDA",
      { riskTolerance: "moderate" },
      "2025-06-01",
      deps,
    );

    expect(agents).toEqual(["fundamental", "technical", "macro"]);
    expect(result.tickers[0].decision.decision).toBe("BUY");
    expect(result.tickers[0].failedAgents).toEqual({});
    expect(dataPolicy).toEqual({ historical: true, allowYahooFundamentals: false });
  });

  it("rejects Yahoo Finance fundamentals for historical runs", async () => {
    const deps = makeDependencies();
    const fetchContext = deps.fetchContext;
    deps.fetchContext = async (ticker, asOf, policy) => ({
      ...(await fetchContext(ticker, asOf, policy)),
      fundamentalSource: "yahoo",
    });

    await expect(
      runPipeline("Analyze NVDA", { riskTolerance: "moderate" }, "2025-06-01", deps),
    ).rejects.toThrow("Historical runs must not use current Yahoo Finance fundamentals");
  });

  it("retries invalid specialist output and exposes failure without blocking other agents", async () => {
    const deps = makeDependencies();
    let attempts = 0;
    deps.runSpecialist = async (agent) => {
      if (agent === "fundamental") {
        attempts += 1;
        if (attempts < 3) return { invalid: true };
      }
      return {
        agent,
        verdict: agent === "technical" ? "BUY" : "HOLD",
        confidence: 0.8,
        key_metrics: [],
        claims: [],
        risks: [],
      };
    };

    const result = await runPipeline(
      "Analyze NVDA",
      { riskTolerance: "moderate" },
      new Date().toISOString().slice(0, 10),
      deps,
      { retries: 2 },
    );

    expect(attempts).toBe(3);
    expect(result.tickers[0].opinions.fundamental).toBeDefined();
  });

  it("writes rationale only after code has computed the decision", async () => {
    const deps = makeDependencies();
    const order: string[] = [];
    deps.writeRationale = async ({ decision }) => {
      order.push(`rationale:${decision.decision}`);
      return "Plain-language explanation.";
    };
    deps.recordPaperDecision = async ({ decision, rationale }) => {
      order.push(`ledger:${decision.decision}:${rationale}`);
    };

    await runPipeline("Analyze NVDA", { riskTolerance: "moderate" }, "2025-06-01", deps);
    expect(order[0]).toMatch(/^rationale:/);
    expect(order[1]).toMatch(/^ledger:/);
    expect(order[1]).toContain(order[0].split(":")[1]);
  });

  it("does not repeat paid agent calls when trace persistence fails", async () => {
    const deps = makeDependencies();
    let calls = 0;
    deps.runSpecialist = async (agent) => {
      calls += 1;
      return {
        agent,
        verdict: "BUY",
        confidence: 0.9,
        key_metrics: [],
        claims: [],
        risks: [],
      };
    };
    deps.trace = async (event) => {
      if (event.type === "agent.completed") throw new Error("trace storage unavailable");
    };

    await expect(
      runPipeline("Analyze NVDA", { riskTolerance: "moderate" }, "2025-06-01", deps),
    ).rejects.toThrow("trace storage unavailable");
    expect(calls).toBe(3);
  });

  it("runs each planned ticker through the same pipeline", async () => {
    const deps = makeDependencies();
    deps.coordinate = async () => ({
      tickers: ["NVDA", "AAPL"],
      horizon: "medium",
      goal: "capital growth",
      subtasks: ["NVDA", "AAPL"].flatMap((ticker) => [
        { agent: "fundamental", ticker },
        { agent: "technical", ticker },
        { agent: "macro", ticker },
        { agent: "sentiment", ticker },
      ]),
    });

    const result = await runPipeline(
      "Compare NVDA and AAPL",
      { riskTolerance: "moderate" },
      new Date().toISOString().slice(0, 10),
      deps,
    );

    expect(result.tickers.map((item) => item.ticker)).toEqual(["NVDA", "AAPL"]);
  });
});
