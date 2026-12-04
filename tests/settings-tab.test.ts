/* eslint-disable @typescript-eslint/no-deprecated -- Exercise the display API used by this plugin. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type LlmTranslatePlugin from "../src/main";
import { LlmTranslateSettingTab } from "../src/settings-tab";
import { createDefaultSettings } from "../src/settings";
import { t } from "../src/i18n";
import { ElementMock } from "./mocks/ui-obsidian";
import type { ModelChoice } from "../src/providers/models";

const discovery = vi.hoisted(() => vi.fn<() => Promise<ModelChoice[]>>());
vi.mock("obsidian", () => import("./mocks/ui-obsidian"));
vi.mock("../src/providers/models", () => ({ CLAUDE_MODELS: [], listCliModels: discovery }));

function pendingModels() {
  let resolve!: (models: ModelChoice[]) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ModelChoice[]>((done, fail) => { resolve = done; reject = fail; });
  discovery.mockReturnValueOnce(promise);
  return { resolve, reject };
}
function setup() {
  const settings = createDefaultSettings();
  settings.activeProvider = "codex-cli";
  const plugin = {
    settings,
    getActiveProviderConfig: () => settings.providers[settings.activeProvider],
    saveSettings: vi.fn().mockResolvedValue(undefined),
    cache: { stats: vi.fn().mockResolvedValue({ entries: 0, bytes: 0 }) }
  };
  const tab = new LlmTranslateSettingTab({} as App, plugin as unknown as LlmTranslatePlugin);
  const container = tab.containerEl as unknown as ElementMock;
  tab.display();
  const setting = (name: string) => {
    const found = container.settings.find(item => item.name === name && (item.dropdown ?? item.text));
    if (!found) throw new Error(`Setting missing: ${name}`);
    return found;
  };
  return { tab, container, plugin, setting };
}
beforeEach(() => discovery.mockReset());

describe("settings model updates", () => {
  it("updates model options without replacing dictionary or executable inputs", async () => {
    const pending = pendingModels();
    const { container, setting } = setup();
    const dictionary = setting(t("conversionDictionary"));
    const executable = setting(t("cliExecutable"));
    const model = setting(t("model"));
    await dictionary.text?.change('{"source":"target"}');
    expect(model.button?.disabled).toBe(true);
    pending.resolve([{ value: "model-a", label: "A" }]);
    await vi.waitFor(() => expect(model.dropdown?.options.has("model-a")).toBe(true));
    expect(container.emptyCount).toBe(1);
    expect(setting(t("conversionDictionary"))).toBe(dictionary);
    expect(setting(t("cliExecutable"))).toBe(executable);
    expect(model.button?.disabled).toBe(false);
  });

  it("keeps the custom selection and typed model during discovery", async () => {
    const pending = pendingModels();
    const { container, setting, plugin } = setup();
    const model = setting(t("model"));
    const custom = setting(t("modelCustom"));
    await model.dropdown?.change("__custom__");
    await custom.text?.change("typed-model");
    pending.resolve([{ value: "model-a", label: "A" }]);
    await vi.waitFor(() => expect(model.dropdown?.options.has("model-a")).toBe(true));
    expect(model.dropdown?.value).toBe("__custom__");
    expect(custom.settingEl.hidden).toBe(false);
    expect(plugin.getActiveProviderConfig().model).toBe("typed-model");
    expect(container.emptyCount).toBe(1);
  });

  it("updates an error in place and enables retry", async () => {
    const pending = pendingModels();
    const { container, setting } = setup();
    const model = setting(t("model"));
    pending.reject(new Error("discovery failed"));
    await vi.waitFor(() => expect(model.description).toContain("discovery failed"));
    expect(model.button?.disabled).toBe(false);
    expect(container.emptyCount).toBe(1);
  });

  it("updates the current controls after a redisplay while discovery is pending", async () => {
    const pending = pendingModels();
    const { tab, container, setting } = setup();
    tab.display();
    const model = setting(t("model"));
    pending.resolve([{ value: "model-b", label: "B" }]);
    await vi.waitFor(() => expect(model.dropdown?.options.has("model-b")).toBe(true));
    expect(container.emptyCount).toBe(2);
    expect(discovery).toHaveBeenCalledTimes(1);
  });

  it("does not update a different provider after discovery completes", async () => {
    const pending = pendingModels();
    const { tab, container, plugin, setting } = setup();
    plugin.settings.activeProvider = "claude-cli";
    tab.display();
    const model = setting(t("model"));
    pending.resolve([{ value: "codex-only", label: "Codex" }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(model.dropdown?.options.has("codex-only")).toBe(false);
    expect(container.emptyCount).toBe(2);
  });
});
