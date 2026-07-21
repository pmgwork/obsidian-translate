import { describe, expect, it } from "vitest";
import { mergeSettings } from "../src/settings";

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
  });

  it.each(["openrouter", "xai"] as const)("accepts %s as the active provider", activeProvider => {
    expect(mergeSettings({ activeProvider }).activeProvider).toBe(activeProvider);
  });

  it("falls back to OpenAI when removed PLaMo settings are loaded", () => {
    expect(mergeSettings({ activeProvider: "plamo-cli" }).activeProvider).toBe("openai");
  });
});
