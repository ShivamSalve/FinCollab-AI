import { describe, expect, it } from "vitest";
import { arbitrate } from "./arbitrate";
import type { AgentOpinion } from "./arbitrate";

const opinion = (agent: AgentOpinion["agent"], verdict: AgentOpinion["verdict"], confidence: number): AgentOpinion => ({
  agent,
  verdict,
  confidence,
  key_metrics: [],
  claims: [],
  risks: [],
});

describe("deterministic supervisor", () => {
  it("aggregates agent opinions in code and returns HOLD on a close tie", () => {
    const result = arbitrate({
      opinions: {
        fundamental: opinion("fundamental", "BUY", 0.8),
        technical: opinion("technical", "SELL", 0.8),
      },
      profile: { riskTolerance: "moderate" },
      horizon: "medium",
      uniformWeights: true,
      riskContext: {},
    });

    expect(result.decision).toBe("HOLD");
    expect(result.conflictTable).toHaveLength(2);
  });

  it("scales excess exposure without changing the decision", () => {
    const result = arbitrate({
      opinions: {
        fundamental: opinion("fundamental", "BUY", 1),
        technical: opinion("technical", "BUY", 1),
      },
      profile: { riskTolerance: "aggressive", maxPositionWeight: 0.18 },
      horizon: "long",
      uniformWeights: true,
      riskContext: { currentPortfolioExposure: 0.84 },
    });

    expect(result.decision).toBe("BUY");
    expect(result.positionWeight).toBeCloseTo(0.01);
    expect(result.firedRules).toContain("portfolio_exposure_cap_scaled");
  });

  it("overrides low-confidence decisions to HOLD", () => {
    const result = arbitrate({
      opinions: {
        fundamental: opinion("fundamental", "BUY", 0.4),
      },
      profile: { riskTolerance: "moderate", minConfidence: 0.7 },
      horizon: "medium",
      uniformWeights: true,
      riskContext: {},
    });

    expect(result.decision).toBe("HOLD");
    expect(result.firedRules).toContain("confidence_below_threshold");
  });
});
