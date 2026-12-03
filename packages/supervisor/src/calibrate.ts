export type CalibrationSample = {
  confidence: number;
  correct: boolean;
};

export type PlattCalibration = {
  kind: "platt";
  version: 1;
  slope: number;
  intercept: number;
};

export type IsotonicCalibration = {
  kind: "isotonic";
  version: 1;
  blocks: Array<{ min: number; max: number; value: number }>;
};

export type CalibrationModel = PlattCalibration | IsotonicCalibration;

function assertSamples(samples: readonly CalibrationSample[]) {
  if (samples.length < 2) throw new Error("At least two calibration samples are required");
  if (samples.some(({ confidence }) => !Number.isFinite(confidence) || confidence < 0 || confidence > 1)) {
    throw new Error("Calibration confidence values must be between 0 and 1");
  }
}

function sigmoid(value: number) {
  if (value >= 0) return 1 / (1 + Math.exp(-value));
  const exp = Math.exp(value);
  return exp / (1 + exp);
}

export function fitPlatt(samples: readonly CalibrationSample[]): PlattCalibration {
  assertSamples(samples);
  let slope = 1;
  let intercept = 0;

  for (let iteration = 0; iteration < 100; iteration++) {
    let gradientSlope = 0;
    let gradientIntercept = 0;
    let hessianSlope = 1e-6;
    let hessianCross = 0;
    let hessianIntercept = 1e-6;

    for (const sample of samples) {
      const target = sample.correct ? 1 : 0;
      const probability = sigmoid(slope * sample.confidence + intercept);
      const residual = probability - target;
      const curvature = probability * (1 - probability);
      gradientSlope += residual * sample.confidence;
      gradientIntercept += residual;
      hessianSlope += curvature * sample.confidence ** 2;
      hessianCross += curvature * sample.confidence;
      hessianIntercept += curvature;
    }

    const determinant = hessianSlope * hessianIntercept - hessianCross ** 2;
    if (determinant < 1e-12) break;
    const stepSlope = (hessianIntercept * gradientSlope - hessianCross * gradientIntercept) / determinant;
    const stepIntercept = (hessianSlope * gradientIntercept - hessianCross * gradientSlope) / determinant;
    slope -= stepSlope;
    intercept -= stepIntercept;
    if (Math.abs(stepSlope) + Math.abs(stepIntercept) < 1e-7) break;
  }

  return { kind: "platt", version: 1, slope, intercept };
}

export function fitIsotonic(samples: readonly CalibrationSample[]): IsotonicCalibration {
  assertSamples(samples);
  const sorted = [...samples].sort((a, b) => a.confidence - b.confidence);
  const blocks: Array<{ min: number; max: number; positives: number; count: number }> = [];

  for (const sample of sorted) {
    blocks.push({
      min: sample.confidence,
      max: sample.confidence,
      positives: sample.correct ? 1 : 0,
      count: 1,
    });

    while (blocks.length > 1) {
      const right = blocks[blocks.length - 1];
      const left = blocks[blocks.length - 2];
      if (left.positives / left.count <= right.positives / right.count) break;
      blocks.splice(-2, 2, {
        min: left.min,
        max: right.max,
        positives: left.positives + right.positives,
        count: left.count + right.count,
      });
    }
  }

  return {
    kind: "isotonic",
    version: 1,
    blocks: blocks.map(({ min, max, positives, count }) => ({
      min,
      max,
      value: positives / count,
    })),
  };
}

export function calibrateConfidence(confidence: number, model?: CalibrationModel): number {
  const bounded = Math.min(1, Math.max(0, confidence));
  if (!model) return bounded;
  if (model.kind === "platt") return sigmoid(model.slope * bounded + model.intercept);
  const block = model.blocks.find((candidate) => bounded <= candidate.max)
    ?? model.blocks[model.blocks.length - 1];
  return block?.value ?? bounded;
}

export function reliabilityDiagram(samples: readonly CalibrationSample[], bins = 10) {
  if (!Number.isInteger(bins) || bins < 1) throw new Error("bins must be a positive integer");
  return Array.from({ length: bins }, (_, index) => {
    const lower = index / bins;
    const upper = (index + 1) / bins;
    const inBin = samples.filter(({ confidence }) => (
      confidence >= lower && (index === bins - 1 ? confidence <= upper : confidence < upper)
    ));
    const meanConfidence = inBin.length
      ? inBin.reduce((sum, item) => sum + item.confidence, 0) / inBin.length
      : 0;
    const accuracy = inBin.length
      ? inBin.filter((item) => item.correct).length / inBin.length
      : 0;
    return { lower, upper, count: inBin.length, meanConfidence, accuracy };
  });
}

export function expectedCalibrationError(samples: readonly CalibrationSample[], bins = 10) {
  if (samples.length === 0) return 0;
  return reliabilityDiagram(samples, bins).reduce(
    (error, bin) => error + (bin.count / samples.length) * Math.abs(bin.accuracy - bin.meanConfidence),
    0,
  );
}
