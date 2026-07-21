import { describe, expect, it } from "vitest";
import { buildScrollAnchorPoints, interpolateAnchors } from "../src/scroll-sync";

describe("scroll sync", () => {
  it("interpolates within corresponding heading segments", () => {
    const points = buildScrollAnchorPoints([
      { source: 200, translation: 300 },
      { source: 600, translation: 900 }
    ], 1_000, 1_500);

    expect(interpolateAnchors(200, points.source, points.translation, 1_500)).toBe(300);
    expect(interpolateAnchors(400, points.source, points.translation, 1_500)).toBe(600);
    expect(interpolateAnchors(600, points.source, points.translation, 1_500)).toBe(900);
  });

  it("clamps positions outside the scrollable range", () => {
    const points = buildScrollAnchorPoints([], 1_000, 2_000);

    expect(interpolateAnchors(-100, points.source, points.translation, 2_000)).toBe(0);
    expect(interpolateAnchors(1_100, points.source, points.translation, 2_000)).toBe(2_000);
  });

  it("discards stale or reversed anchor pairs", () => {
    const points = buildScrollAnchorPoints([
      { source: 200, translation: 400 },
      { source: 400, translation: 300 },
      { source: 600, translation: 800 },
      { source: Number.NaN, translation: 900 }
    ], 1_000, 1_200);

    expect(points).toEqual({ source: [0, 200, 600, 1_000], translation: [0, 400, 800, 1_200] });
  });
});
