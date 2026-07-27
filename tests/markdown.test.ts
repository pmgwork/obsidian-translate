import { describe, expect, it } from "vitest";
import { PlaceholderIntegrityError, protectMarkdown, restoreMarkdown } from "../src/markdown/protect";
import { isMarkdownPath } from "../src/utils/path";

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

  it("accepts reordered placeholders but rejects missing, duplicated, or altered placeholders", () => {
    const protectedMarkdown = protectMarkdown("Visit https://example.com and `code`.");
    const tokens = Array.from(protectedMarkdown.placeholders.keys());
    expect(tokens).toHaveLength(2);
    const first = tokens[0] ?? "";
    const second = tokens[1] ?? "";
    const reordered = protectedMarkdown.text
      .replace(first, "__FIRST__")
      .replace(second, first)
      .replace("__FIRST__", second);
    expect(restoreMarkdown(reordered, protectedMarkdown)).toBe("Visit `code` and https://example.com.");
    expect(() => restoreMarkdown(protectedMarkdown.text.replace(first, ""), protectedMarkdown)).toThrow(PlaceholderIntegrityError);
    expect(() => restoreMarkdown(protectedMarkdown.text.replace(first, second), protectedMarkdown)).toThrow(PlaceholderIntegrityError);
    expect(() => restoreMarkdown(protectedMarkdown.text.replace(first, `${first.slice(0, -3)}999}}`), protectedMarkdown)).toThrow(PlaceholderIntegrityError);
  });

  it("preserves indented and variably closed fences, display math, and complex code spans", () => {
    const source = `Before

   \`\`\`\`ts
const message = "do not translate";
   \`\`\`\`\`

$$ E = mc^2 $$

Use \`\`code with a \` backtick\`\` here.

   ~~~
unterminated fenced content`;
    const protectedMarkdown = protectMarkdown(source);

    expect(protectedMarkdown.text).toContain("Before");
    expect(protectedMarkdown.text).toContain(" here.");
    expect(protectedMarkdown.text).not.toContain("do not translate");
    expect(protectedMarkdown.text).not.toContain("E = mc^2");
    expect(protectedMarkdown.text).not.toContain("code with a ` backtick");
    expect(protectedMarkdown.text).not.toContain("unterminated fenced content");
    expect(restoreMarkdown(protectedMarkdown.text, protectedMarkdown)).toBe(source);
  });

  it("accepts only Markdown file paths", () => {
    expect(isMarkdownPath("Notes/example.md")).toBe(true);
    expect(isMarkdownPath("Notes/EXAMPLE.MD")).toBe(true);
    expect(isMarkdownPath("attachments/example.pdf")).toBe(false);
    expect(isMarkdownPath("canvas.canvas")).toBe(false);
  });

  it("preserves configured terms in prose without matching inside longer ASCII words", () => {
    const source = "OpenAI and AI are tools. OpenAIは製品です。 The word PAIR stays visible.";
    const protectedMarkdown = protectMarkdown(source, ["AI", "OpenAI"]);

    expect(protectedMarkdown.text).not.toContain("OpenAI");
    expect(protectedMarkdown.text).toContain("PAIR");
    expect(restoreMarkdown(protectedMarkdown.text, protectedMarkdown)).toBe(source);
  });
});
