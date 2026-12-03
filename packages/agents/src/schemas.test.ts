import { describe, expect, it } from "vitest";
import { gateCitations, specialistOutputSchema } from "./schemas";

const validOutput = {
  agent: "technical",
  verdict: "BUY",
  confidence: 0.8,
  key_metrics: [{ id: "M:rsi14", name: "RSI14", value: 52, source: "computed" }],
  claims: [
    { text: "RSI is neutral", evidence_id: "M:rsi14" },
    { text: "Unsupported statement", evidence_id: "C404" },
  ],
  risks: [],
};

describe("specialist contracts and citation gate", () => {
  it("validates the shared specialist JSON schema", () => {
    expect(specialistOutputSchema.parse(validOutput).agent).toBe("technical");
  });

  it("drops claims citing evidence not supplied to the agent", () => {
    const output = gateCitations(specialistOutputSchema.parse(validOutput), [
      { id: "M:rsi14", kind: "metric", name: "RSI14", value: 48, source: "computed" },
    ]);

    expect(output.claims).toHaveLength(1);
    expect(output.key_metrics[0].value).toBe(48);
    expect(output.citationCoverage).toBe(0.5);
    expect(output.droppedClaims).toBe(1);
  });
});
