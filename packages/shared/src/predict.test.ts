import { describe, expect, it } from "vitest";
import { FEATURE_KEYS, fitModel, predict, topRiskFactors, type Sample } from "./predict";

function data(): Sample[] {
  let s = 42;
  const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  return Array.from({ length: 200 }, () => {
    const ability = r();
    const x = {
      coverage: Math.min(1, Math.max(0, ability + (r() - 0.5) * 0.3)),
      cgpa: 5 + ability * 4 + (r() - 0.5),
      backlogs: ability < 0.25 ? 2 : 0,
      mock: r() < 0.3 ? null : ability * 100,
      confidence: r() < 0.3 ? null : ability,
    };
    return { x, y: (ability + (r() - 0.5) * 0.2 > 0.5 ? 1 : 0) as 0 | 1 };
  });
}

describe("placement model", () => {
  const model = fitModel(data());

  it("is deterministic", () => {
    expect(fitModel(data()).weights).toEqual(model.weights);
  });

  it("learns that stronger profiles are more likely to place", () => {
    const strong = predict(model, { coverage: 0.9, cgpa: 8.8, backlogs: 0, mock: 80, confidence: 0.8 }).probability;
    const weak = predict(model, { coverage: 0.1, cgpa: 5.5, backlogs: 3, mock: 20, confidence: 0.2 }).probability;
    expect(strong).toBeGreaterThan(0.8);
    expect(weak).toBeLessThan(0.2);
    expect(model.accuracy).toBeGreaterThan(0.8);
  });

  it("uses no protected attributes and explains the weakest factors", () => {
    expect(FEATURE_KEYS).not.toContain("gender" as never);
    expect(FEATURE_KEYS).not.toContain("category" as never);
    const p = predict(model, { coverage: 0.05, cgpa: 8.5, backlogs: 0, mock: null, confidence: null });
    const top = topRiskFactors(p.contributions);
    expect(top[0].feature).toBe("coverage");
    expect(top.every((c) => !c.imputed)).toBe(true);
    expect(p.contributions.find((c) => c.feature === "mock")?.imputed).toBe(true);
  });
});
