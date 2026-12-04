import { Notice, PluginSettingTab, Setting, type App, type ButtonComponent, type DropdownComponent, type TextComponent } from "obsidian";
import type LlmTranslatePlugin from "./main";
import { t } from "./i18n";
import { CLAUDE_MODELS, listCliModels, type ModelChoice } from "./providers/models";
import type { ProviderId } from "./types";

function languageOptions(): Record<string, string> {
  return {
    Japanese: t("languageJapanese"),
    English: t("languageEnglish"),
    "Simplified Chinese": t("languageSimplifiedChinese"),
    "Traditional Chinese": t("languageTraditionalChinese"),
    Korean: t("languageKorean"),
    Spanish: t("languageSpanish"),
    French: t("languageFrench"),
    German: t("languageGerman"),
    custom: t("languageCustom")
  };
}

export class LlmTranslateSettingTab extends PluginSettingTab {
  private readonly modelLists = new Map<string, ModelChoice[]>();
  private readonly loadingModels = new Set<string>();
  private readonly modelErrors = new Map<string, string>();
  private modelControls: { key: string; update: () => void } | null = null;

  constructor(app: App, private readonly plugin: LlmTranslatePlugin) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    this.modelControls = null;
    containerEl.empty();

    new Setting(containerEl).setName(t("provider")).setHeading();
    new Setting(containerEl)
      .setName(t("provider"))
      .setDesc(t("providerDesc"))
      .addDropdown(dropdown => dropdown
        .addOptions({
          "claude-cli": "Claude Code CLI",
          "antigravity-cli": "Antigravity CLI",
          "codex-cli": "Codex CLI",

        })
        .setValue(this.plugin.settings.activeProvider)
        .onChange(async value => {
          this.plugin.settings.activeProvider = value as ProviderId;
          await this.plugin.saveSettings();
          this.display();
        }));

    const config = this.plugin.getActiveProviderConfig();
    const modelKey = `${config.id}:${config.executablePath}`;
    const models = config.id === "claude-cli" ? CLAUDE_MODELS : this.modelLists.get(modelKey) ?? [];
    const custom = config.model !== "" && !models.some(model => model.value === config.model);
    let customMode = custom;
    let modelDropdown: DropdownComponent;
    let refreshButton: ButtonComponent | undefined;
    let customText: TextComponent;
    const modelSetting = new Setting(containerEl)
      .setName(t("model"))
      .setDesc(this.modelErrors.get(modelKey) ?? (this.loadingModels.has(modelKey) ? t("modelsLoading") : config.id === "claude-cli" ? t("claudeModelDesc") : t("cliModelDesc")))
      .addDropdown(dropdown => {
        modelDropdown = dropdown;
        dropdown.addOption("", t("modelDefault"));
        for (const model of models) dropdown.addOption(model.value, model.label);
        dropdown.addOption("__custom__", t("modelCustom"));
        dropdown.setValue(custom ? "__custom__" : config.model).onChange(async value => {
          if (value === "__custom__") {
            customMode = true;
            customText.setValue(config.model);
            customInput.settingEl.show();
          } else {
            customMode = false;
            customInput.settingEl.hide();
            config.model = value;
            await this.plugin.saveSettings();
          }
        });
      });
    if (config.id !== "claude-cli") modelSetting.addButton(button => {
      refreshButton = button;
      return button
        .setButtonText(t("modelsRefresh"))
        .setDisabled(this.loadingModels.has(modelKey))
        .onClick(() => { void refreshModels(); });
    });
    const customInput = new Setting(containerEl)
      .setName(t("modelCustom"))
      .addText(text => {
        customText = text;
        return text.setValue(custom ? config.model : "").onChange(async value => {
          config.model = value.trim();
          await this.plugin.saveSettings();
        });
      });
    if (!custom) customInput.settingEl.hide();
    const updateModelControls = (): void => {
      const choices = config.id === "claude-cli" ? CLAUDE_MODELS : this.modelLists.get(modelKey) ?? [];
      modelDropdown.selectEl.empty();
      modelDropdown.addOption("", t("modelDefault"));
      for (const model of choices) modelDropdown.addOption(model.value, model.label);
      modelDropdown.addOption("__custom__", t("modelCustom"));
      modelDropdown.setValue(customMode ? "__custom__" : config.model);
      modelSetting.setDesc(this.modelErrors.get(modelKey) ?? (this.loadingModels.has(modelKey)
        ? t("modelsLoading") : config.id === "claude-cli" ? t("claudeModelDesc") : t("cliModelDesc")));
      refreshButton?.setDisabled(this.loadingModels.has(modelKey));
    };
    this.modelControls = { key: modelKey, update: updateModelControls };
    const refreshModels = async (): Promise<void> => {
      if (this.loadingModels.has(modelKey)) return;
      this.loadingModels.add(modelKey);
      this.modelErrors.delete(modelKey);
      this.modelControls?.update();
      try { this.modelLists.set(modelKey, await listCliModels({ ...config })); }
      catch (error) { this.modelErrors.set(modelKey, `${t("modelsFailed")} ${error instanceof Error ? error.message : ""}`); }
      finally {
        this.loadingModels.delete(modelKey);
        const current = this.plugin.getActiveProviderConfig();
        if (containerEl.isConnected && `${current.id}:${current.executablePath}` === modelKey
          && this.modelControls?.key === modelKey) this.modelControls.update();
      }
    };
    if (config.id !== "claude-cli" && !this.modelLists.has(modelKey) && !this.modelErrors.has(modelKey)) void refreshModels();
    new Setting(containerEl)
      .setName(t("cliExecutable"))
      .setDesc(t("cliExecutableDesc"))
      .addText(text => text.setValue(config.executablePath).onChange(async value => {
        config.executablePath = value.trim();
        await this.plugin.saveSettings();
      }));
    new Setting(containerEl).setName(t("targetLanguage")).setHeading();
    new Setting(containerEl)
      .setName(t("targetLanguage"))
      .setDesc(t("targetLanguageDesc"))
      .addDropdown(dropdown => dropdown
        .addOptions(languageOptions())
        .setValue(this.plugin.settings.targetLanguage)
        .onChange(async value => {
          this.plugin.settings.targetLanguage = value;
          await this.plugin.saveSettings();
          this.display();
        }));
    if (this.plugin.settings.targetLanguage === "custom") {
      new Setting(containerEl)
        .setName(t("customLanguage"))
        .addText(text => text.setValue(this.plugin.settings.customTargetLanguage).onChange(async value => {
          this.plugin.settings.customTargetLanguage = value;
          await this.plugin.saveSettings();
        }));
    }

    new Setting(containerEl).setName(t("terminology")).setHeading();
    new Setting(containerEl)
      .setName(t("conversionDictionary"))
      .setDesc(t("conversionDictionaryDesc"))
      .addTextArea(text => {
        text
          .setValue(this.plugin.settings.conversionDictionary)
          .onChange(async value => {
            this.plugin.settings.conversionDictionary = value;
            await this.plugin.saveSettings();
          });
        text.inputEl.placeholder = t("conversionDictionaryPlaceholder");
        text.inputEl.rows = 12;
        text.inputEl.addClass("llm-translate__dictionary");
      });

    new Setting(containerEl).setName(t("cache")).setHeading();
    const usage = new Setting(containerEl).setName(t("cache"));
    void this.plugin.cache.stats(this.plugin.settings.cacheNamespace).then(stats => {
      usage.setDesc(t("cacheUsage", { entries: stats.entries, size: formatBytes(stats.bytes) }));
    });
    new Setting(containerEl)
      .setName(t("clearCache"))
      .addButton(button => button.setButtonText(t("clearCache")).setWarning().onClick(async () => {
        await this.plugin.cache.clear(this.plugin.settings.cacheNamespace);
        new Notice(t("cacheCleared"));
        this.display();
      }));
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}
