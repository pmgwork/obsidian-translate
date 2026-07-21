import { describe, expect, it } from "vitest";
import { translateMarkdown } from "../src/translation-engine";
import type { ProviderConfig, TranslationProvider } from "../src/types";

const config: ProviderConfig = { id: "openai-compatible", model: "test", endpoint: "http://localhost/v1", secretId: "" };

describe("translation engine", () => {
  it("retries a chunk once when a provider corrupts a protected placeholder", async () => {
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
    const progress: number[] = [];
    const result = await translateMarkdown(
      "Hello https://example.com",
      "Japanese",
      provider,
      config,
      null,
      value => progress.push(value.completed),
      () => true
    );
    expect(calls).toBe(2);
    expect(result.markdown).toBe("こんにちは https://example.com");
    expect(result.usage).toEqual({ inputTokens: 2, outputTokens: 2 });
    expect(progress).toEqual([0, 1]);
  });

  it("does not return partial output when a chunk fails", async () => {
    const provider: TranslationProvider = {
      id: "openai-compatible",
      validateConfig: () => null,
      translate: () => Promise.reject(new Error("provider failed"))
    };
    await expect(translateMarkdown("Hello", "Japanese", provider, config, null, () => undefined, () => true))
      .rejects.toThrow("provider failed");
  });
});
