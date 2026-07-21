import { Notice, PluginSettingTab, SecretComponent, Setting, type App } from "obsidian";
import type TranslateViewPlugin from "./main";
import { t } from "./i18n";
import type { ProviderId } from "./types";

const LANGUAGE_OPTIONS: Record<string, string> = {
  Japanese: "日本語 / Japanese",
  English: "英語 / English",
  "Simplified Chinese": "簡体字中国語 / Simplified Chinese",
  "Traditional Chinese": "繁体字中国語 / Traditional Chinese",
  Korean: "韓国語 / Korean",
  Spanish: "スペイン語 / Spanish",
  French: "フランス語 / French",
  German: "ドイツ語 / German",
  custom: "その他 / Custom"
};

export class TranslateViewSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: TranslateViewPlugin) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName(t("provider")).setHeading();
    new Setting(containerEl)
      .setName(t("provider"))
      .setDesc(t("providerDesc"))
      .addDropdown(dropdown => dropdown
        .addOptions({
          openai: t("providerOpenAI"),
          anthropic: t("providerAnthropic"),
          gemini: t("providerGemini"),
          openrouter: t("providerOpenRouter"),
          xai: t("providerXAI"),
          "openai-compatible": t("providerCompatible"),
          "plamo-cli": t("providerPlamoCli")
        })
        .setValue(this.plugin.settings.activeProvider)
        .onChange(async value => {
          this.plugin.settings.activeProvider = value as ProviderId;
          await this.plugin.saveSettings();
          this.display();
        }));

    const config = this.plugin.getActiveProviderConfig();
    if (config.id === "plamo-cli") {
      new Setting(containerEl).setDesc(t("plamoDesktopOnly"));
      new Setting(containerEl)
        .setName(t("plamoExecutable"))
        .setDesc(t("plamoExecutableDesc"))
        .addText(text => text.setValue(config.endpoint).onChange(async value => {
          config.endpoint = value.trim();
          await this.plugin.saveSettings();
        }));
      new Setting(containerEl)
        .setName(t("plamoPrecision"))
        .addDropdown(dropdown => dropdown
          .addOptions({ "4bit": "4bit", "8bit": "8bit", bf16: "bf16" })
          .setValue(config.model)
          .onChange(async value => {
            config.model = value;
            await this.plugin.saveSettings();
          }));
    } else {
      new Setting(containerEl)
        .setName(t("model"))
        .addText(text => text.setValue(config.model).onChange(async value => {
          config.model = value.trim();
          await this.plugin.saveSettings();
        }));
      new Setting(containerEl)
        .setName(t("endpoint"))
        .addText(text => text.setValue(config.endpoint).onChange(async value => {
          config.endpoint = value.trim();
          await this.plugin.saveSettings();
        }));
      new Setting(containerEl)
        .setName(t("apiKey"))
        .setDesc(t("apiKeyDesc"))
        .addComponent(element => new SecretComponent(this.app, element)
          .setValue(config.secretId)
          .onChange(async value => {
            config.secretId = value;
            await this.plugin.saveSettings();
          }));
    }

    new Setting(containerEl).setName(t("targetLanguage")).setHeading();
    new Setting(containerEl)
      .setName(t("targetLanguage"))
      .setDesc(t("targetLanguageDesc"))
      .addDropdown(dropdown => dropdown
        .addOptions(LANGUAGE_OPTIONS)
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
