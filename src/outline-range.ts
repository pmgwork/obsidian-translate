import type { OutlineRange, TranslatedRange } from "./types";

export const FIRST_HEADING_RANGE: OutlineRange = {
  startHeadingIndex: 0,
  endHeadingIndex: 0
};

export function readOutlineRange(value: unknown): OutlineRange {
  if (!isRecord(value)) return FIRST_HEADING_RANGE;
  const candidate = isRecord(value.range)
    ? value.range
    : isRecord(value.scope) && value.scope.kind === "outline"
      ? value.scope
      : value;
  if (!Number.isInteger(candidate.startHeadingIndex) || !Number.isInteger(candidate.endHeadingIndex)) {
    return FIRST_HEADING_RANGE;
  }
  const startHeadingIndex = candidate.startHeadingIndex as number;
  const endHeadingIndex = candidate.endHeadingIndex as number;
  if (startHeadingIndex < 0 || endHeadingIndex < startHeadingIndex) return FIRST_HEADING_RANGE;
  return { startHeadingIndex, endHeadingIndex };
}

export function createTranslatedRange(
  sourceLength: number,
  range: OutlineRange,
  headingOffsets: number[]
): TranslatedRange | null {
  if (headingOffsets.length === 0) return null;
  const length = Math.max(0, sourceLength);
  const startHeadingIndex = clamp(range.startHeadingIndex, 0, headingOffsets.length - 1);
  const endHeadingIndex = clamp(range.endHeadingIndex, startHeadingIndex, headingOffsets.length - 1);
  const from = clamp(headingOffsets[startHeadingIndex] ?? 0, 0, length);
  const to = clamp(headingOffsets[endHeadingIndex + 1] ?? length, from, length);
  return {
    from,
    to,
    firstHeadingIndex: startHeadingIndex,
    headingCount: endHeadingIndex - startHeadingIndex + 1
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  const integer = Number.isFinite(value) ? Math.trunc(value) : minimum;
  return Math.min(maximum, Math.max(minimum, integer));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
