export interface ProtectedMarkdown {
  text: string;
  nonce: string;
  placeholders: Map<string, string>;
}

export class PlaceholderIntegrityError extends Error {
  constructor() {
    super("The translation changed protected Markdown placeholders.");
    this.name = "PlaceholderIntegrityError";
  }
}

export function protectMarkdown(markdown: string, protectedTerms: string[] = []): ProtectedMarkdown {
  const nonce = crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  const placeholders = new Map<string, string>();
  let sequence = 0;
  const protect = (value: string): string => {
    const token = `{{TVP_${nonce}_${String(sequence++).padStart(5, "0")}}}`;
    placeholders.set(token, value);
    return token;
  };

  let text = markdown;
  text = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, protect);
  text = protectDelimitedBlocks(text, protect);
  text = text.replace(/%%[\s\S]*?%%/g, protect);
  text = text.replace(/^<(?<tag>[A-Za-z][\w-]*)\b[^>]*>[\s\S]*?<\/\k<tag>>[ \t]*$/gm, protect);
  text = text.replace(/!\[\[[^\]]+\]\]/g, protect);
  text = text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_match, target: string, alias: string) => `[[${protect(target)}|${alias}]]`);
  text = text.replace(/\[\[[^|\]]+\]\]/g, protect);
  text = protectCodeSpans(text, protect);
  text = text.replace(/\$\$(?:\\.|(?!\$\$)[^\r\n])+\$\$/g, protect);
  text = text.replace(/(^|[^$])\$(?!\$)(?:\\.|[^$\n])+\$/g, (match, prefix: string) => `${prefix}${protect(match.slice(prefix.length))}`);
  text = text.replace(/(!?\[[^\]]*\])\(([^)]+)\)/g, (_match, label: string, destination: string) => `${label}(${protect(destination)})`);
  text = text.replace(/<https?:\/\/[^>]+>/gi, protect);
  text = text.replace(/https?:\/\/[^\s)>\]}]+/gi, protect);
  text = text.replace(/(^|[\s(])(#(?:[\p{L}\p{N}_/-]+))/gmu, (_match, prefix: string, tag: string) => `${prefix}${protect(tag)}`);
  text = text.replace(/<\/?[A-Za-z][^>]*>/g, protect);
  text = protectConfiguredTerms(text, protectedTerms, protect);

  return { text, nonce, placeholders };
}

function protectConfiguredTerms(
  text: string,
  terms: string[],
  protect: (value: string) => string
): string {
  const uniqueTerms = Array.from(new Set(terms.filter(term => term.length > 0)))
    .sort((left, right) => right.length - left.length);
  let output = text;
  for (const term of uniqueTerms) {
    const escaped = escapeRegExp(term);
    const hasAsciiWordEdges = /^[A-Za-z0-9_].*[A-Za-z0-9_]$/.test(term);
    const pattern = hasAsciiWordEdges
      ? new RegExp(`(^|[^A-Za-z0-9_])(${escaped})(?![A-Za-z0-9_])`, "g")
      : new RegExp(escaped, "g");
    output = replaceOutsidePlaceholders(output, segment => segment.replace(
      pattern,
      hasAsciiWordEdges
        ? (_match, prefix: string, value: string) => `${prefix}${protect(value)}`
        : value => protect(value)
    ));
  }
  return output;
}

function replaceOutsidePlaceholders(text: string, replace: (segment: string) => string): string {
  const tokenPattern = /\{\{TVP_[A-F0-9]+_[0-9]{5}\}\}/g;
  let output = "";
  let offset = 0;
  for (const match of text.matchAll(tokenPattern)) {
    const index = match.index;
    output += replace(text.slice(offset, index));
    output += match[0];
    offset = index + match[0].length;
  }
  return output + replace(text.slice(offset));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function protectDelimitedBlocks(text: string, protect: (value: string) => string): string {
  const lines = text.match(/[^\r\n]*(?:\r\n|\n|$)/g) ?? [];
  if (lines.at(-1) === "") lines.pop();
  const output: string[] = [];

  for (let index = 0; index < lines.length;) {
    const line = lines[index] ?? "";
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence?.[1]) {
      const marker = fence[1].charAt(0);
      const minimumLength = fence[1].length;
      let end = index + 1;
      while (end < lines.length && !isClosingFence(lines[end] ?? "", marker, minimumLength)) end += 1;
      if (end < lines.length) end += 1;
      output.push(protect(lines.slice(index, end).join("")));
      index = end;
      continue;
    }

    if (/^ {0,3}\$\$[ \t]*(?:\r?\n|$)/.test(line)) {
      let end = index + 1;
      while (end < lines.length && !/^ {0,3}\$\$[ \t]*(?:\r?\n|$)/.test(lines[end] ?? "")) end += 1;
      if (end < lines.length) {
        end += 1;
        output.push(protect(lines.slice(index, end).join("")));
        index = end;
        continue;
      }
    }

    output.push(line);
    index += 1;
  }
  return output.join("");
}

function isClosingFence(line: string, marker: string, minimumLength: number): boolean {
  const match = /^ {0,3}(`+|~+)[ \t]*(?:\r?\n|$)/.exec(line);
  return Boolean(match?.[1]?.startsWith(marker) && match[1].length >= minimumLength);
}

function protectCodeSpans(text: string, protect: (value: string) => string): string {
  const output: string[] = [];
  let index = 0;
  while (index < text.length) {
    const opening = text.indexOf("`", index);
    if (opening < 0) {
      output.push(text.slice(index));
      break;
    }
    output.push(text.slice(index, opening));
    const openingLength = backtickRunLength(text, opening);
    let closing = opening + openingLength;
    for (;;) {
      closing = text.indexOf("`", closing);
      if (closing < 0) break;
      const closingLength = backtickRunLength(text, closing);
      if (closingLength === openingLength) {
        output.push(protect(text.slice(opening, closing + closingLength)));
        index = closing + closingLength;
        break;
      }
      closing += closingLength;
    }
    if (closing < 0) {
      output.push(text.slice(opening, opening + openingLength));
      index = opening + openingLength;
    }
  }
  return output.join("");
}

function backtickRunLength(text: string, start: number): number {
  let end = start;
  while (text[end] === "`") end += 1;
  return end - start;
}

export function restoreMarkdown(translated: string, protectedMarkdown: ProtectedMarkdown): string {
  const { nonce, placeholders } = protectedMarkdown;
  const seen = new Set<string>();
  const tokenPattern = new RegExp(`\\{\\{TVP_${nonce}_[0-9]{5}\\}\\}`, "g");
  for (const match of translated.matchAll(tokenPattern)) {
    const token = match[0];
    if (seen.has(token) || !placeholders.has(token)) throw new PlaceholderIntegrityError();
    seen.add(token);
  }
  if (seen.size !== placeholders.size) throw new PlaceholderIntegrityError();

  let restored = translated;
  for (const [token, original] of placeholders) {
    restored = restored.replace(token, () => original);
  }
  return restored;
}

export function restorePartialMarkdown(translated: string, protectedMarkdown: ProtectedMarkdown): string {
  let safePrefix = translated;
  const openToken = safePrefix.lastIndexOf("{{TVP_");
  if (openToken > safePrefix.lastIndexOf("}}")) safePrefix = safePrefix.slice(0, openToken);
  for (const [token, original] of protectedMarkdown.placeholders) {
    safePrefix = safePrefix.replaceAll(token, original);
  }
  return safePrefix;
}

export function validatePlaceholders(original: string, translated: string, nonce: string): void {
  const tokenPattern = new RegExp(`\\{\\{TVP_${nonce}_[0-9]{5}\\}\\}`, "g");
  const before = original.match(tokenPattern) ?? [];
  const after = translated.match(tokenPattern) ?? [];
  if (before.length !== after.length || before.some((token, index) => token !== after[index])) {
    throw new PlaceholderIntegrityError();
  }
}
