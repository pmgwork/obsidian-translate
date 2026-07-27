import { getLanguage, MarkdownView, Notice, Platform, Plugin, TFile, type App, type WorkspaceLeaf } from "obsidian";
import { TranslationCache, type CacheContext } from "./cache/cache";
import { PROMPT_VERSION, VIEW_TYPE_TRANSLATION } from "./constants";
import { setLocale, t } from "./i18n";
import { createProviders } from "./providers";
import { createDefaultSettings, getEffectiveTargetLanguage, mergeSettings, normalizeConversionDictionary, parseTermsFile, type PersistedPluginData, type TranslationTerms, type TranslateViewSettings } from "./settings";
import { TranslateViewSettingTab } from "./settings-tab";
import { TranslationView } from "./translation-view";
import type { ProviderConfig, ProviderId } from "./types";
import { isMarkdownPath } from "./utils/path";
import { sha256 } from "./utils/hash";

interface AppWithSetting extends App {
  setting: {
    open(): void;
    openTabById(id: string): void;
  };
}

export default class TranslateViewPlugin extends Plugin {
  override settings: TranslateViewSettings = createDefaultSettings();
  readonly cache = new TranslationCache();
  readonly providers = createProviders();
  private settingTab: TranslateViewSettingTab | null = null;

  override async onload(): Promise<void> {
    setLocale(getLanguage());
    await this.loadSettings();
    this.registerView(VIEW_TYPE_TRANSLATION, leaf => new TranslationView(leaf, this));
    this.settingTab = new TranslateViewSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.addCommand({
      id: "translate-current-note",
      name: t("commandTranslate"),
      checkCallback: checking => {
        const file = this.activeMarkdownFile();
        if (!file) return false;
        if (!checking) void this.openTranslation(file);
        return true;
      }
    });
    this.addRibbonIcon("languages", t("commandTranslate"), () => {
      const file = this.activeMarkdownFile();
      if (!file) {
        new Notice(t("noSource"));
        return;
      }
      void this.openTranslation(file);
    });

    this.registerEvent(this.app.workspace.on("file-open", file => {
      if (file && isMarkdownPath(file.path)) this.syncTranslationViews(file);
    }));
    this.registerEvent(this.app.workspace.on("active-leaf-change", leaf => {
      if (!(leaf?.view instanceof MarkdownView) || !leaf.view.file) return;
      this.syncTranslationViews(leaf.view.file);
    }));

    this.registerEvent(this.app.vault.on("modify", file => {
      if (!(file instanceof TFile)) return;
      for (const view of this.translationViews()) {
        if (view.getState().sourcePath === file.path) void view.refreshForChange();
      }
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      if (!(file instanceof TFile)) return;
      void this.cache.rename(this.settings.cacheNamespace, oldPath, file.path);
      for (const view of this.translationViews()) view.handleRename(oldPath, file.path);
    }));
    this.registerEvent(this.app.vault.on("delete", file => {
      for (const view of this.translationViews()) view.handleDelete(file.path);
    }));
  }

  override onunload(): void {
    this.cache.close();
  }

  async saveSettings(): Promise<void> {
    const data: PersistedPluginData = { settings: this.settings };
    await this.saveData(data);
  }

  getActiveProviderConfig(): ProviderConfig {
    return this.settings.providers[this.settings.activeProvider];
  }

  async createCacheContext(sourcePath: string, sourceHash: string, terms: TranslationTerms): Promise<CacheContext> {
    return {
      namespace: this.settings.cacheNamespace,
      sourcePath,
      sourceHash,
      targetLanguage: getEffectiveTargetLanguage(this.settings),
      provider: { ...this.getActiveProviderConfig() },
      promptVersion: PROMPT_VERSION,
      dictionaryHash: await sha256(normalizeConversionDictionary(JSON.stringify(Object.fromEntries(
        terms.dictionary.map(entry => [entry.source, entry.target])
      )))),
      protectedTermsHash: await sha256(JSON.stringify(terms.protectedTerms))
    };
  }

  getTranslationTerms(): TranslationTerms {
    const value = this.settings.conversionDictionary.trim();
    if (!value) return { dictionary: [], protectedTerms: [] };
    try {
      return parseTermsFile(value);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Invalid JSON.";
      throw new Error(`Unable to read the conversion dictionary: ${detail}`);
    }
  }

  providerDisplayName(id: ProviderId): string {
    const keys: Record<ProviderId, Parameters<typeof t>[0]> = {
      openai: "providerOpenAI",
      anthropic: "providerAnthropic",
      gemini: "providerGemini",
      openrouter: "providerOpenRouter",
      xai: "providerXAI",
      "openai-compatible": "providerCompatible"
    };
    return t(keys[id]);
  }

  openSettings(): void {
    const app = this.app as AppWithSetting;
    app.setting.open();
    app.setting.openTabById(this.manifest.id);
  }

  refreshSettingsCacheStats(): void {
    this.settingTab?.display();
  }

  async setScrollSyncEnabled(enabled: boolean): Promise<void> {
    this.settings.scrollSync = enabled;
    await this.saveSettings();
    for (const view of this.translationViews()) view.refreshScrollSync();
  }

  private async loadSettings(): Promise<void> {
    this.settings = mergeSettings(await this.loadData() as unknown);
    await this.saveSettings();
  }

  private activeMarkdownFile(): TFile | null {
    const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file ?? this.app.workspace.getActiveFile();
    return file && isMarkdownPath(file.path) ? file : null;
  }

  private async openTranslation(file: TFile): Promise<void> {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_TRANSLATION)[0];
    leaf ??= Platform.isMobile ? this.app.workspace.getLeaf("tab") : this.app.workspace.getLeaf("split", "vertical");
    await leaf.setViewState({ type: VIEW_TYPE_TRANSLATION, active: true, state: { sourcePath: file.path } });
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.isDeferred) await leaf.loadIfDeferred();
  }

  private syncTranslationViews(file: TFile): void {
    for (const view of this.translationViews()) {
      if (view.getState().sourcePath === file.path) continue;
      void view.showSource(file.path);
    }
  }

  private translationViews(): TranslationView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE_TRANSLATION)
      .map((leaf: WorkspaceLeaf) => leaf.view)
      .filter((view): view is TranslationView => view instanceof TranslationView);
  }
}
