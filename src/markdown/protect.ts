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

export function protectMarkdown(markdown: string): ProtectedMarkdown {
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
  text = text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, protect);
  text = text.replace(/^\$\$[ \t]*\n[\s\S]*?^\$\$[ \t]*$/gm, protect);
  text = text.replace(/%%[\s\S]*?%%/g, protect);
  text = text.replace(/^<(?<tag>[A-Za-z][\w-]*)\b[^>]*>[\s\S]*?<\/\k<tag>>[ \t]*$/gm, protect);
  text = text.replace(/!\[\[[^\]]+\]\]/g, protect);
  text = text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_match, target: string, alias: string) => `[[${protect(target)}|${alias}]]`);
  text = text.replace(/\[\[[^|\]]+\]\]/g, protect);
  text = text.replace(/`+[^`\n]+`+/g, protect);
  text = text.replace(/(^|[^$])\$(?!\$)(?:\\.|[^$\n])+\$/g, (match, prefix: string) => `${prefix}${protect(match.slice(prefix.length))}`);
  text = text.replace(/(!?\[[^\]]*\])\(([^)]+)\)/g, (_match, label: string, destination: string) => `${label}(${protect(destination)})`);
  text = text.replace(/<https?:\/\/[^>]+>/gi, protect);
  text = text.replace(/https?:\/\/[^\s)>\]}]+/gi, protect);
  text = text.replace(/(^|[\s(])(#(?:[\p{L}\p{N}_/-]+))/gmu, (_match, prefix: string, tag: string) => `${prefix}${protect(tag)}`);
  text = text.replace(/<\/?[A-Za-z][^>]*>/g, protect);

  return { text, nonce, placeholders };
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
    restored = restored.replace(token, original);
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
