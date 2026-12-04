import { describe, expect, it } from "vitest";
import { mergeSettings, parseConversionDictionary, parseTermsFile } from "../src/settings";

describe("settings migration", () => {
  it("removes API settings while migrating existing CLI executable paths", () => {
    const settings = mergeSettings({
      activeProvider: "openrouter",
      targetLanguage: "English",
      cacheNamespace: "existing-cache",
      conversionDictionary: '{"hello":"こんにちは"}',
      providers: {
        openrouter: { model: "old-model", endpoint: "https://example.com", secretId: "old-secret" },
        "codex-cli": { model: "custom-model", endpoint: "/custom/codex", secretId: "unused" }
      }
    });
    expect(settings.activeProvider).toBe("claude-cli");
    expect(Object.keys(settings.providers).sort()).toEqual(["antigravity-cli", "claude-cli", "codex-cli"]);
    expect(settings.providers["codex-cli"]).toEqual({ id: "codex-cli", model: "custom-model", executablePath: "/custom/codex" });
    expect(settings.cacheNamespace).toBe("existing-cache");
    expect(settings.targetLanguage).toBe("English");
    expect(settings.conversionDictionary).toContain("こんにちは");
    expect(JSON.stringify(settings)).not.toContain("secretId");
    expect(JSON.stringify(settings)).not.toContain("old-model");
  });

  it("discards the legacy scroll synchronization preference", () => {
    expect(mergeSettings({ scrollSync: false })).not.toHaveProperty("scrollSync");
  });

  it.each(["claude-cli", "codex-cli", "antigravity-cli"] as const)("accepts %s as the active provider", activeProvider => {
    expect(mergeSettings({ activeProvider }).activeProvider).toBe(activeProvider);
  });

  it("falls back to Claude CLI when removed PLaMo settings are loaded", () => {
    expect(mergeSettings({ activeProvider: "plamo-cli" }).activeProvider).toBe("claude-cli");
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
