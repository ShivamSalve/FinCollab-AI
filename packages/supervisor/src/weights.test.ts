import { describe, expect, it } from "vitest";
import { fitCredibilityWeights } from "./weights";

describe("credibility weight fitting", () => {
  it("fits versioned normalized weights from a validation window", () => {
    const fitted = fitCredibilityWeights([
      { agent: "fundamental", verdict: "BUY", realizedReturn: 0.1 },
      { agent: "technical", verdict: "SELL", realizedReturn: 0.1 },
      { agent: "macro", verdict: "HOLD", realizedReturn: 0.01 },
      { agent: "sentiment", verdict: "BUY", realizedReturn: 0.1 },
    ], 3, "2024-01-01", "2024-12-31");

    expect(fitted.version).toBe(3);
    expect(Object.values(fitted.weights).reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1);
    expect(fitted.weights.fundamental).toBeGreaterThan(fitted.weights.technical);
  });
});
