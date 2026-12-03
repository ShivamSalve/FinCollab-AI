import type { AgentName, SpecialistOutput } from "@fincollab/agents";
import { profileWeights, uniformCredibilityWeights } from "./weights";
import type { Horizon } from "./weights";
import { applyRiskRules } from "./risk";
import type { RiskContext, RiskProfile } from "./risk";
import { calibrateConfidence } from "./calibrate";
import type { CalibrationModel } from "./calibrate";

export type AgentOpinion = SpecialistOutput & {
  citationCoverage?: number;
};

export type ArbitrationInput = {
  opinions: Partial<Record<AgentName, AgentOpinion | null>>;
  profile: RiskProfile;
  horizon: Horizon;
  credibilityWeights?: Partial<Record<AgentName, number>>;
  uniformWeights?: boolean;
  calibrationModel?: CalibrationModel;
  riskContext: Omit<RiskContext, "calibratedConfidence" | "desiredPositionWeight">;
  tieMargin?: number;
  contradictionPenalty?: number;
};

export type ArbitrationResult = {
  decision: "BUY" | "HOLD" | "SELL";
  rawConfidence: number;
  calibratedConfidence: number;
  positionWeight: number;
  firedRules: string[];
  conflictTable: Array<{ agent: AgentName; verdict: string; score: number }>;
  scores: Record<"BUY" | "HOLD" | "SELL", number>;
};

const verdicts = ["BUY", "HOLD", "SELL"] as const;
const agentNames: AgentName[] = ["fundamental", "technical", "macro", "sentiment"];

export function arbitrate(input: ArbitrationInput): ArbitrationResult {
  const profileWeight = profileWeights[input.profile.riskTolerance][input.horizon];
  const credibility = input.uniformWeights
    ? uniformCredibilityWeights
    : { ...uniformCredibilityWeights, ...input.credibilityWeights };
  const scores = { BUY: 0, HOLD: 0, SELL: 0 };
  const conflictTable: ArbitrationResult["conflictTable"] = [];
  let total = 0;
  const presentVerdicts = new Set<string>();

  for (const agent of agentNames) {
    const opinion = input.opinions[agent];
    if (!opinion) continue;
    const weight = profileWeight[agent] * (credibility[agent] ?? 0);
    const confidence = opinion.confidence;
    const score = weight * confidence;
    scores[opinion.verdict] += score;
    total += score;
    presentVerdicts.add(opinion.verdict);
    conflictTable.push({ agent, verdict: opinion.verdict, score });
  }

  const ranked = [...verdicts].sort((a, b) => scores[b] - scores[a]);
  const first = ranked[0];
  const second = ranked[1];
  const tieMargin = input.tieMargin ?? 0.05;
  let decision = total === 0 || scores[first] - scores[second] <= tieMargin
    ? "HOLD"
    : first;

  const contradictionPenalty = presentVerdicts.size > 1 ? (input.contradictionPenalty ?? 0.1) : 0;
  const rawConfidence = total > 0
    ? Math.max(0, scores[decision] / total - contradictionPenalty)
    : 0;
  const calibratedConfidence = calibrateConfidence(rawConfidence, input.calibrationModel);
  const risk = applyRiskRules(input.profile, {
    ...input.riskContext,
    calibratedConfidence,
    desiredPositionWeight: decision === "BUY" ? calibratedConfidence * (input.profile.maxPositionWeight ?? 0.18) : 0,
  });
  if (risk.decisionOverride) decision = risk.decisionOverride;

  return {
    decision,
    rawConfidence,
    calibratedConfidence,
    positionWeight: risk.positionWeight,
    firedRules: risk.firedRules,
    conflictTable,
    scores,
  };
}
