import { describe, expect, it } from "vitest";
import { splitMarkdown } from "../src/markdown/chunk";
import { PlaceholderIntegrityError, protectMarkdown, restoreMarkdown, validateChunkPlaceholders } from "../src/markdown/protect";

describe("Markdown protection", () => {
  it("preserves structural and non-translatable content while leaving prose visible", () => {
    const source = `---
title: Original
---
# Hello

Read [the docs](https://example.com/a?q=1), [[Notes/Target|friendly note]], and #topic.

> [!note] Important
> Body text

Inline \`const value = 1\` and $x+y$.

\`\`\`ts
console.log("do not translate");
\`\`\`

%% hidden comment %%`;
    const protectedMarkdown = protectMarkdown(source);
    expect(protectedMarkdown.text).toContain("# Hello");
    expect(protectedMarkdown.text).toContain("friendly note");
    expect(protectedMarkdown.text).not.toContain("https://example.com");
    expect(protectedMarkdown.text).not.toContain("console.log");

    const translated = protectedMarkdown.text
      .replace("Hello", "こんにちは")
      .replace("the docs", "ドキュメント")
      .replace("friendly note", "親しみやすいノート")
      .replace("Body text", "本文");
    const restored = restoreMarkdown(translated, protectedMarkdown);
    expect(restored).toContain("# こんにちは");
    expect(restored).toContain("[ドキュメント](https://example.com/a?q=1)");
    expect(restored).toContain("[[Notes/Target|親しみやすいノート]]");
    expect(restored).toContain("console.log(\"do not translate\")");
    expect(restored).toContain("title: Original");
    expect(restored).toContain("#topic");
  });

  it("rejects missing, duplicated, reordered, or altered placeholders", () => {
    const protectedMarkdown = protectMarkdown("Visit https://example.com and `code`.");
    const tokens = Array.from(protectedMarkdown.placeholders.keys());
    expect(tokens).toHaveLength(2);
    expect(() => restoreMarkdown(protectedMarkdown.text.replace(tokens[0] ?? "", ""), protectedMarkdown)).toThrow(PlaceholderIntegrityError);
    expect(() => validateChunkPlaceholders(protectedMarkdown.text, protectedMarkdown.text.replace(tokens[0] ?? "", tokens[1] ?? ""), protectedMarkdown.nonce)).toThrow(PlaceholderIntegrityError);
  });
});

describe("Markdown chunking", () => {
  it("splits on block boundaries and carries heading context", () => {
    const text = `# First\n\n${"a".repeat(40)}\n\n## Second\n\n${"b".repeat(40)}\n`;
    const chunks = splitMarkdown(text, 55);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[1]?.headingContext).toBe("First");
    expect(chunks.map(chunk => chunk.text).join("" )).toBe(text);
  });

  it("never cuts through a protected placeholder", () => {
    const token = "{{TVP_ABCDEF123456_00000}}";
    const text = `${"x".repeat(19)}${token}${"y".repeat(30)}`;
    const chunks = splitMarkdown(text, 20);
    expect(chunks.map(chunk => chunk.text).join("")).toBe(text);
    expect(chunks.some(chunk => chunk.text.includes(token))).toBe(true);
  });
});
