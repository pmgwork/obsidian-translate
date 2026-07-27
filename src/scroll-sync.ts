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
  return buildBoundedScrollAnchorPoints(pairs, 0, sourceMaximum, 0, translationMaximum);
}

export function buildBoundedScrollAnchorPoints(
  pairs: ScrollAnchorPair[],
  sourceStart: number,
  sourceEnd: number,
  translationStart: number,
  translationEnd: number
): ScrollAnchorPoints {
  const normalizedSourceStart = Math.min(sourceStart, sourceEnd);
  const normalizedSourceEnd = Math.max(sourceStart, sourceEnd);
  const normalizedTranslationStart = Math.min(translationStart, translationEnd);
  const normalizedTranslationEnd = Math.max(translationStart, translationEnd);
  const source = [normalizedSourceStart];
  const translation = [normalizedTranslationStart];
  let previousSource = normalizedSourceStart;
  let previousTranslation = normalizedTranslationStart;

  const sortedPairs = [...pairs].sort((a, b) => a.source - b.source);
  for (const pair of sortedPairs) {
    const sourcePoint = clamp(pair.source, normalizedSourceStart, normalizedSourceEnd);
    const translationPoint = clamp(pair.translation, normalizedTranslationStart, normalizedTranslationEnd);
    if (!Number.isFinite(sourcePoint) || !Number.isFinite(translationPoint)) continue;
    if (sourcePoint <= previousSource || translationPoint <= previousTranslation) continue;
    if (sourcePoint >= normalizedSourceEnd || translationPoint >= normalizedTranslationEnd) continue;
    source.push(sourcePoint);
    translation.push(translationPoint);
    previousSource = sourcePoint;
    previousTranslation = translationPoint;
  }

  source.push(normalizedSourceEnd);
  translation.push(normalizedTranslationEnd);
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

export interface AlignedContentPaddings {
  source: number;
  translation: number;
}

export function alignedContentPaddings(
  sourceBasePadding: number,
  translationBasePadding: number,
  sourceAnchorTop: number,
  translationAnchorTopAtBase: number,
  sourceMaximumExtraPadding: number,
  translationMaximumExtraPadding: number
): AlignedContentPaddings {
  const difference = translationAnchorTopAtBase - sourceAnchorTop;
  return {
    source: sourceBasePadding + clamp(
      difference,
      0,
      Math.max(0, sourceMaximumExtraPadding)
    ),
    translation: translationBasePadding + clamp(
      -difference,
      0,
      Math.max(0, translationMaximumExtraPadding)
    )
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
