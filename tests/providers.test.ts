import { describe, expect, it, vi } from "vitest";
import { createProviders } from "../src/providers";
import { createUserPrompt } from "../src/providers/prompt";

vi.mock("obsidian", () => ({ Platform: { isDesktopApp: true } }));

describe("providers", () => {
  it("registers only the three CLI providers", () => {
    expect(Object.keys(createProviders()).sort()).toEqual(["antigravity-cli", "claude-cli", "codex-cli"]);
  });

  it("includes configured dictionary entries in the translation prompt", () => {
    const prompt = createUserPrompt({
      text: "An agent uses a workspace.", targetLanguage: "Japanese",
      dictionary: [{ source: "workspace", target: "ワークスペース" }]
    });
    expect(prompt).toContain('{"source":"workspace","target":"ワークスペース"}');
    expect(prompt).toContain("An agent uses a workspace.");
  });
});
