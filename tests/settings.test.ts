import { describe, expect, it } from "vitest";
import { mergeSettings, parseConversionDictionary, parseTermsFile } from "../src/settings";

describe("settings migration", () => {
  it("adds first-class provider defaults to previously saved settings", () => {
    const settings = mergeSettings({
      activeProvider: "openai",
      targetLanguage: "English",
      providers: {
        openai: {
          id: "openai",
          model: "custom-openai-model",
          endpoint: "https://example.com/v1/responses",
          secretId: "saved-openai-key"
        }
      }
    });

    expect(settings.providers.openai.model).toBe("custom-openai-model");
    expect(settings.providers.openrouter).toMatchObject({
      id: "openrouter",
      model: "anthropic/claude-haiku-4.5",
      endpoint: "https://openrouter.ai/api/v1"
    });
    expect(settings.providers.xai).toMatchObject({
      id: "xai",
      model: "grok-4.5",
      endpoint: "https://api.x.ai/v1"
    });
    expect(settings.scrollSync).toBe(true);
  });

  it("preserves a disabled scroll synchronization preference", () => {
    expect(mergeSettings({ scrollSync: false }).scrollSync).toBe(false);
  });

  it.each(["openrouter", "xai"] as const)("accepts %s as the active provider", activeProvider => {
    expect(mergeSettings({ activeProvider }).activeProvider).toBe(activeProvider);
  });

  it("falls back to OpenAI when removed PLaMo settings are loaded", () => {
    expect(mergeSettings({ activeProvider: "plamo-cli" }).activeProvider).toBe("openai");
  });

  it("parses a JSON object as a conversion dictionary", () => {
    expect(parseConversionDictionary(JSON.stringify({
      affordance: "アフォーダンス",
      EEG: "脳波(EEG)",
      ignored: 42
    }))).toEqual([
      { source: "affordance", target: "アフォーダンス" },
      { source: "EEG", target: "脳波(EEG)" }
    ]);
  });

  it("rejects invalid JSON and the wrong JSON container type", () => {
    expect(parseConversionDictionary('{ "affordance": }')).toEqual([]);
    expect(parseConversionDictionary('["affordance", "BCI"]')).toEqual([]);
  });

  it("treats same-value dictionary entries as terms that must not be translated", () => {
    expect(parseTermsFile(JSON.stringify({
      affordance: "アフォーダンス",
      EEG: "脳波(EEG)",
      BCI: "BCI"
    }))).toEqual({
      dictionary: [
        { source: "affordance", target: "アフォーダンス" },
        { source: "EEG", target: "脳波(EEG)" }
      ],
      protectedTerms: ["BCI"]
    });
  });
});
