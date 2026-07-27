import { Notice, PluginSettingTab, SecretComponent, Setting, type App } from "obsidian";
import type TranslateViewPlugin from "./main";
import { t } from "./i18n";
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
          "openai-compatible": t("providerCompatible")
        })
        .setValue(this.plugin.settings.activeProvider)
        .onChange(async value => {
          this.plugin.settings.activeProvider = value as ProviderId;
          await this.plugin.saveSettings();
          this.display();
        }));

    const config = this.plugin.getActiveProviderConfig();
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
      .addComponent(element => {
        const idEl = element.createEl("code", {
          cls: "translate-view__secret-id",
          text: secretIdLabel(config.secretId)
        });
        return new SecretComponent(this.app, element)
          .setValue(config.secretId)
          .onChange(async value => {
            config.secretId = value;
            idEl.setText(secretIdLabel(value));
            await this.plugin.saveSettings();
          });
      });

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
        text.inputEl.addClass("translate-view__dictionary");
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

function secretIdLabel(secretId: string): string {
  return secretId ? t("secretId", { id: secretId }) : t("noSecretId");
}
