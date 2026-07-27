import { describe, expect, it } from "vitest";
import { createTranslatedRange, FIRST_HEADING_RANGE, readOutlineRange } from "../src/outline-range";

describe("outline range", () => {
  it("selects from one heading through the next selected heading", () => {
    expect(createTranslatedRange(100, {
      startHeadingIndex: 1,
      endHeadingIndex: 2
    }, [10, 30, 60, 90])).toEqual({
      from: 30,
      to: 90,
      firstHeadingIndex: 1,
      headingCount: 2
    });
  });

  it("returns null when a note has no headings", () => {
    expect(createTranslatedRange(100, FIRST_HEADING_RANGE, [])).toBeNull();
  });

  it("reads current and legacy outline state safely", () => {
    expect(readOutlineRange({ range: { startHeadingIndex: 2, endHeadingIndex: 3 } }))
      .toEqual({ startHeadingIndex: 2, endHeadingIndex: 3 });
    expect(readOutlineRange({ scope: { kind: "outline", startHeadingIndex: 1, endHeadingIndex: 4 } }))
      .toEqual({ startHeadingIndex: 1, endHeadingIndex: 4 });
    expect(readOutlineRange({ scope: { kind: "note" } })).toEqual(FIRST_HEADING_RANGE);
  });
});
