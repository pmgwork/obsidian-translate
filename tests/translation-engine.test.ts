import { describe, expect, it, vi } from "vitest";
import { translateMarkdown } from "../src/translation-engine";
import type { ProviderConfig, TranslationProvider } from "../src/types";

const config: ProviderConfig = { id: "openai-compatible", model: "test", endpoint: "http://localhost/v1", secretId: "" };

describe("translation engine", () => {
  it("sends a long document in one provider request", async () => {
    const source = `# Long note\n\n${"whole document context ".repeat(1_000)}`;
    const translate = vi.fn((request: { text: string }) => Promise.resolve({
      text: request.text,
      model: "test",
      usage: {},
      completedAt: Date.now()
    }));
    const provider: TranslationProvider = {
      id: "openai-compatible",
      validateConfig: () => null,
      translate
    };

    const result = await translateMarkdown(source, "Japanese", [], [], provider, config, null, () => undefined, undefined, () => true);

    expect(translate).toHaveBeenCalledOnce();
    expect(translate.mock.calls[0]?.[0].text).toHaveLength(source.length);
    expect(result.markdown).toBe(source);
  });

  it("translates the entire document and retries once when a provider corrupts a protected placeholder", async () => {
    let calls = 0;
    const provider: TranslationProvider = {
      id: "openai-compatible",
      validateConfig: () => null,
      translate: request => {
        calls += 1;
        return Promise.resolve({
          text: calls === 1 ? request.text.replace(/\{\{TVP_[^}]+\}\}/, "BROKEN") : request.text.replace("Hello", "こんにちは"),
          model: "test",
          usage: { inputTokens: 2, outputTokens: 2 },
          completedAt: Date.now()
        });
      }
    };
    const result = await translateMarkdown(
      "Hello https://example.com",
      "Japanese",
      [],
      [],
      provider,
      config,
      null,
      () => undefined,
      undefined,
      () => true
    );
    expect(calls).toBe(2);
    expect(result.markdown).toBe("こんにちは https://example.com");
    expect(result.usage).toEqual({ inputTokens: 2, outputTokens: 2 });
  });

  it("restores protected Markdown before emitting live output", async () => {
    const partials: string[] = [];
    const provider: TranslationProvider = {
      id: "openai-compatible",
      validateConfig: () => null,
      translate: (request, _config, _apiKey, options) => {
        const translated = request.text.replace("Hello", "こんにちは");
        options?.onPartial?.(translated);
        return Promise.resolve({ text: translated, model: "test", usage: {}, completedAt: Date.now() });
      }
    };

    await translateMarkdown(
      "Hello https://example.com",
      "Japanese",
      [],
      [],
      provider,
      config,
      null,
      partial => partials.push(partial),
      undefined,
      () => true
    );

    expect(partials).toEqual(["こんにちは https://example.com"]);
    expect(partials[0]).not.toContain("{{TVP_");
  });

  it("fails without returning partial output when the request fails", async () => {
    const provider: TranslationProvider = {
      id: "openai-compatible",
      validateConfig: () => null,
      translate: () => Promise.reject(new Error("provider failed"))
    };
    await expect(translateMarkdown("Hello", "Japanese", [], [], provider, config, null, () => undefined, undefined, () => true))
      .rejects.toThrow("provider failed");
  });
});
