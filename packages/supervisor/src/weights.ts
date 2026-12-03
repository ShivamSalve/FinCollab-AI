import type { AgentName } from "@fincollab/agents";

export type RiskTolerance = "conservative" | "moderate" | "aggressive";
export type Horizon = "short" | "medium" | "long";

type WeightTable = Record<RiskTolerance, Record<Horizon, Record<AgentName, number>>>;

export const profileWeights: WeightTable = {
  conservative: {
    short: { fundamental: 0.3, technical: 0.2, macro: 0.35, sentiment: 0.15 },
    medium: { fundamental: 0.35, technical: 0.15, macro: 0.35, sentiment: 0.15 },
    long: { fundamental: 0.4, technical: 0.1, macro: 0.35, sentiment: 0.15 },
  },
  moderate: {
    short: { fundamental: 0.25, technical: 0.35, macro: 0.2, sentiment: 0.2 },
    medium: { fundamental: 0.3, technical: 0.25, macro: 0.25, sentiment: 0.2 },
    long: { fundamental: 0.4, technical: 0.15, macro: 0.25, sentiment: 0.2 },
  },
  aggressive: {
    short: { fundamental: 0.2, technical: 0.4, macro: 0.1, sentiment: 0.3 },
    medium: { fundamental: 0.3, technical: 0.3, macro: 0.15, sentiment: 0.25 },
    long: { fundamental: 0.4, technical: 0.2, macro: 0.15, sentiment: 0.25 },
  },
};

export const uniformCredibilityWeights: Record<AgentName, number> = {
  fundamental: 0.25,
  technical: 0.25,
  macro: 0.25,
  sentiment: 0.25,
};

export type CredibilitySample = {
  agent: AgentName;
  verdict: "BUY" | "HOLD" | "SELL";
  realizedReturn: number;
};

export function fitCredibilityWeights(
  samples: readonly CredibilitySample[],
  version: number,
  windowStart: string,
  windowEnd: string,
) {
  if (samples.length === 0) throw new Error("Cannot fit credibility weights without validation samples");
  if (!Number.isInteger(version) || version < 1) throw new Error("Weight version must be a positive integer");

  const counts = Object.fromEntries(
    Object.keys(uniformCredibilityWeights).map((agent) => [agent, { correct: 0, total: 0 }]),
  ) as Record<AgentName, { correct: number; total: number }>;

  for (const sample of samples) {
    const outcome = sample.realizedReturn > 0.03
      ? "BUY"
      : sample.realizedReturn < -0.03
        ? "SELL"
        : "HOLD";
    const correct = sample.verdict === outcome;
    counts[sample.agent].total += 1;
    if (correct) counts[sample.agent].correct += 1;
  }

  const smoothed = Object.fromEntries(
    Object.entries(counts).map(([agent, count]) => [
      agent,
      (count.correct + 1) / (count.total + 2),
    ]),
  ) as Record<AgentName, number>;
  const totalScore = Object.values(smoothed).reduce((sum, score) => sum + score, 0);
  const weights = Object.fromEntries(
    Object.entries(smoothed).map(([agent, score]) => [agent, score / totalScore]),
  ) as Record<AgentName, number>;

  return {
    version,
    method: "smoothed_rolling_hit_rate",
    windowStart,
    windowEnd,
    sampleCount: samples.length,
    fittedAt: new Date().toISOString(),
    counts,
    weights,
  };
}
