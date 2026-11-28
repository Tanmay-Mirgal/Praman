// Transparent placement-likelihood model (logistic regression, deterministic, no AI).
// It only ever produces a SUGGESTION for a human officer. It never sets a label by itself.
// Protected attributes (gender, category) are deliberately not features.

export const FEATURE_KEYS = ["coverage", "cgpa", "backlogs", "mock", "confidence"] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  coverage: "Verified skills for the target role",
  cgpa: "CGPA",
  backlogs: "Active backlogs",
  mock: "Latest mock drive score",
  confidence: "Evidence confidence",
};

export interface Features {
  coverage: number; // 0..1
  cgpa: number; // 0..10
  backlogs: number; // count
  mock: number | null; // 0..100, null when no attempt
  confidence: number | null; // 0..1, null when no evidence
}

export interface Sample {
  x: Features;
  y: 0 | 1;
}

export interface Model {
  weights: number[];
  bias: number;
  means: number[]; // training means of the scaled features (used for imputation + contributions)
  n: number;
  accuracy: number;
}

const scale = (f: Features, means?: number[]): number[] => {
  const raw: Array<number | null> = [f.coverage, f.cgpa / 10, Math.min(f.backlogs, 5) / 5, f.mock === null ? null : f.mock / 100, f.confidence];
  return raw.map((v, i) => (v === null ? (means ? means[i] : 0.5) : v));
};

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function fitModel(samples: Sample[], opts: { iterations?: number; lr?: number; l2?: number } = {}): Model {
  const { iterations = 600, lr = 0.8, l2 = 0.01 } = opts;
  const dim = FEATURE_KEYS.length;
  const n = samples.length;
  // training means ignore missing values
  const means = FEATURE_KEYS.map((_, i) => {
    const vals = samples
      .map((s) => [s.x.coverage, s.x.cgpa / 10, Math.min(s.x.backlogs, 5) / 5, s.x.mock === null ? null : s.x.mock / 100, s.x.confidence][i])
      .filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0.5;
  });
  const X = samples.map((s) => scale(s.x, means));
  let w = new Array(dim).fill(0);
  let b = 0;
  for (let it = 0; it < iterations && n > 0; it++) {
    const gw = new Array(dim).fill(0);
    let gb = 0;
    for (let k = 0; k < n; k++) {
      const err = sigmoid(X[k].reduce((s, v, i) => s + (v - means[i]) * w[i], b)) - samples[k].y;
      for (let i = 0; i < dim; i++) gw[i] += err * (X[k][i] - means[i]);
      gb += err;
    }
    w = w.map((wi, i) => wi - lr * (gw[i] / n + l2 * wi));
    b -= (lr * gb) / n;
  }
  const model: Model = { weights: w, bias: b, means, n, accuracy: 0 };
  // bias is relative to mean-centred features
  const correct = samples.filter((s) => (predict(model, s.x).probability >= 0.5 ? 1 : 0) === s.y).length;
  model.accuracy = n ? correct / n : 0;
  return model;
}

export interface Contribution {
  feature: FeatureKey;
  label: string;
  /** Effect on the log-odds relative to a typical student (negative = pushes towards not placed). */
  effect: number;
  imputed: boolean;
}

export function predict(model: Model, f: Features): { probability: number; contributions: Contribution[] } {
  const x = scale(f, model.means);
  const raw = [f.mock === null, f.confidence === null];
  const contributions = FEATURE_KEYS.map((key, i) => ({
    feature: key,
    label: FEATURE_LABELS[key],
    effect: model.weights[i] * (x[i] - model.means[i]),
    imputed: (key === "mock" && raw[0]) || (key === "confidence" && raw[1]),
  }));
  const z = model.bias + contributions.reduce((s, c) => s + c.effect, 0);
  return { probability: sigmoid(z), contributions };
}

/** The factors pulling a student down the most (for the officer's review, never shown as a score to the student). */
export function topRiskFactors(contributions: Contribution[], count = 3): Contribution[] {
  return [...contributions]
    .filter((c) => c.effect < -0.05 && !c.imputed)
    .sort((a, b) => a.effect - b.effect)
    .slice(0, count);
}

export const AT_RISK_THRESHOLD = 0.4;
