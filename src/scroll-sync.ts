export interface ScrollAnchorPair {
  source: number;
  translation: number;
}

export interface ScrollAnchorPoints {
  source: number[];
  translation: number[];
}

export function buildScrollAnchorPoints(
  pairs: ScrollAnchorPair[],
  sourceMaximum: number,
  translationMaximum: number
): ScrollAnchorPoints {
  const source = [0];
  const translation = [0];
  let previousSource = 0;
  let previousTranslation = 0;

  const sortedPairs = [...pairs].sort((a, b) => a.source - b.source);
  for (const pair of sortedPairs) {
    const sourcePoint = clamp(pair.source, 0, sourceMaximum);
    const translationPoint = clamp(pair.translation, 0, translationMaximum);
    if (!Number.isFinite(sourcePoint) || !Number.isFinite(translationPoint)) continue;
    if (sourcePoint <= previousSource || translationPoint <= previousTranslation) continue;
    if (sourcePoint >= sourceMaximum || translationPoint >= translationMaximum) continue;
    source.push(sourcePoint);
    translation.push(translationPoint);
    previousSource = sourcePoint;
    previousTranslation = translationPoint;
  }

  source.push(sourceMaximum);
  translation.push(translationMaximum);
  return { source, translation };
}

export function interpolateAnchors(value: number, from: number[], to: number[], maximum: number): number {
  const lastSegment = Math.min(from.length, to.length) - 2;
  if (lastSegment < 0) return 0;
  const segment = Math.min(lastSegment, Math.max(0, from.findLastIndex(point => point <= value)));
  const fromStart = from[segment] ?? 0;
  const fromEnd = from[segment + 1] ?? fromStart;
  const toStart = to[segment] ?? 0;
  const toEnd = to[segment + 1] ?? toStart;
  const progress = fromEnd > fromStart ? (value - fromStart) / (fromEnd - fromStart) : 0;
  return clamp(toStart + progress * (toEnd - toStart), 0, maximum);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
