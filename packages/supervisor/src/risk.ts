import type { RiskTolerance } from "./weights";

export type RiskProfile = {
  riskTolerance: RiskTolerance;
  maxPositionWeight?: number;
  maxPortfolioExposure?: number;
  maxSectorExposure?: number;
  minConfidence?: number;
  maxVix?: number;
};

export type RiskContext = {
  calibratedConfidence: number;
  vix?: number;
  annualizedVolatility?: number;
  currentPortfolioExposure?: number;
  currentSectorExposure?: number;
  sector?: string;
  desiredPositionWeight: number;
};

export type RiskResult = {
  decisionOverride?: "HOLD";
  positionWeight: number;
  firedRules: string[];
};

const riskScale: Record<RiskTolerance, number> = {
  conservative: 0.6,
  moderate: 0.8,
  aggressive: 1,
};

export function applyRiskRules(profile: RiskProfile, context: RiskContext): RiskResult {
  const firedRules: string[] = [];
  let positionWeight = Math.max(0, context.desiredPositionWeight);
  const maxPosition = (profile.maxPositionWeight ?? 0.18) * riskScale[profile.riskTolerance];
  const maxExposure = profile.maxPortfolioExposure ?? 0.85;
  const maxSectorExposure = profile.maxSectorExposure ?? 0.35;

  if (context.calibratedConfidence < (profile.minConfidence ?? 0.55)) {
    firedRules.push("confidence_below_threshold");
    return { decisionOverride: "HOLD", positionWeight: 0, firedRules };
  }
  if (context.vix !== undefined && context.vix > (profile.maxVix ?? 40)) {
    firedRules.push("vix_above_limit");
    return { decisionOverride: "HOLD", positionWeight: 0, firedRules };
  }

  if (context.annualizedVolatility && context.annualizedVolatility > 0) {
    const volatilityScale = Math.min(1, 0.3 / context.annualizedVolatility);
    positionWeight *= volatilityScale;
    if (volatilityScale < 1) firedRules.push("volatility_scaled_position");
  }

  if (positionWeight > maxPosition) {
    positionWeight = maxPosition;
    firedRules.push("single_position_cap_scaled");
  }

  const remainingPortfolio = Math.max(0, maxExposure - (context.currentPortfolioExposure ?? 0));
  if (positionWeight > remainingPortfolio) {
    positionWeight = remainingPortfolio;
    firedRules.push("portfolio_exposure_cap_scaled");
  }

  const remainingSector = Math.max(0, maxSectorExposure - (context.currentSectorExposure ?? 0));
  if (positionWeight > remainingSector) {
    positionWeight = remainingSector;
    firedRules.push("sector_exposure_cap_scaled");
  }

  return { positionWeight, firedRules };
}
