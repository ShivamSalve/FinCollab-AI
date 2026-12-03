import { describe, expect, it } from "vitest";
import {
  calibrateConfidence,
  expectedCalibrationError,
  fitIsotonic,
  fitPlatt,
  reliabilityDiagram,
} from "./calibrate";

describe("confidence calibration", () => {
  const samples = [
    { confidence: 0.2, correct: false },
    { confidence: 0.4, correct: false },
    { confidence: 0.6, correct: true },
    { confidence: 0.8, correct: true },
  ];

  it("fits Platt scaling and maps confidence to a probability", () => {
    const model = fitPlatt(samples);
    expect(model.kind).toBe("platt");
    expect(calibrateConfidence(0.8, model)).toBeGreaterThan(calibrateConfidence(0.2, model));
  });

  it("fits monotonic isotonic blocks", () => {
    const model = fitIsotonic(samples);
    const low = calibrateConfidence(0.2, model);
    const high = calibrateConfidence(0.8, model);
    expect(high).toBeGreaterThanOrEqual(low);
  });

  it("computes expected calibration error and reliability bins", () => {
    expect(expectedCalibrationError(samples, 2)).toBeGreaterThan(0);
    expect(reliabilityDiagram(samples, 2)).toHaveLength(2);
  });
});
