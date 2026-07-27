import { describe, expect, it } from "vitest";
import { alignedContentPaddings, buildBoundedScrollAnchorPoints, buildScrollAnchorPoints, interpolateAnchors } from "../src/scroll-sync";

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

  it("adds bounded padding to whichever document starts higher", () => {
    expect(alignedContentPaddings(24, 24, 180, 600, 700, 700)).toEqual({
      source: 444,
      translation: 24
    });
    expect(alignedContentPaddings(24, 24, 600, 180, 700, 700)).toEqual({
      source: 24,
      translation: 444
    });
    expect(alignedContentPaddings(24, 24, 100, 1_000, 500, 700)).toEqual({
      source: 524,
      translation: 24
    });
  });

  it("maps a selected source interval to the full translation range", () => {
    const points = buildBoundedScrollAnchorPoints([
      { source: 500, translation: 300 }
    ], 300, 900, 0, 1_200);

    expect(points).toEqual({
      source: [300, 500, 900],
      translation: [0, 300, 1_200]
    });
    expect(interpolateAnchors(100, points.source, points.translation, 1_200)).toBe(0);
    expect(interpolateAnchors(1_000, points.source, points.translation, 1_200)).toBe(1_200);
  });

});
