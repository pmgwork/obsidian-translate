import { ButtonComponent, Component, ItemView, MarkdownRenderer, MarkdownView, Notice, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type TranslateViewPlugin from "./main";
import { VIEW_TYPE_TRANSLATION } from "./constants";
import { t } from "./i18n";
import { getEffectiveTargetLanguage } from "./settings";
import type { CacheEntry, TranslationViewState } from "./types";
import { sha256 } from "./utils/hash";
import { translateMarkdown } from "./translation-engine";

export class TranslationView extends ItemView {
  private sourcePath = "";
  private entry: CacheEntry | null = null;
  private stale = false;
  private sourceMissing = false;
  private translating = false;
  private partialMarkdown = "";
  private errorMessage = "";
  private generation = 0;
  private abortController: AbortController | null = null;
  private partialRenderTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private renderComponent: Component | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: TranslateViewPlugin) {
    super(leaf);
    this.navigation = false;
  }

  getViewType(): string {
    return VIEW_TYPE_TRANSLATION;
  }

  getDisplayText(): string {
    if (!this.sourcePath) return t("viewTitle");
    const name = this.sourcePath.split("/").at(-1)?.replace(/\.md$/i, "") ?? t("viewTitle");
    return `${t("viewTitle")}: ${name}`;
  }

  override getIcon(): string {
    return "languages";
  }

  override getState(): Record<string, unknown> {
    return { sourcePath: this.sourcePath } satisfies TranslationViewState;
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const path = readSourcePath(state);
    if (path) await this.showSource(path, false);
  }

  async showSource(sourcePath: string, translateIfMissing: boolean): Promise<void> {
    this.cancelActiveTranslation();
    this.generation += 1;
    this.sourcePath = sourcePath;
    this.entry = null;
    this.stale = false;
    this.sourceMissing = false;
    this.partialMarkdown = "";
    this.errorMessage = "";
    await this.loadCache(translateIfMissing);
  }

  async refreshForChange(): Promise<void> {
    if (!this.sourcePath) return;
    if (this.translating) {
      this.cancelActiveTranslation();
      this.generation += 1;
    }
    await this.loadCache(false);
  }

  handleRename(oldPath: string, newPath: string): void {
    if (this.sourcePath !== oldPath) return;
    if (this.translating) {
      this.cancelActiveTranslation();
      this.generation += 1;
    }
    this.sourcePath = newPath;
    if (this.entry) this.entry = { ...this.entry, sourcePath: newPath };
    this.render();
  }

  handleDelete(path: string): void {
    if (this.sourcePath !== path) return;
    this.cancelActiveTranslation();
    this.generation += 1;
    this.sourceMissing = true;
    this.render();
  }

  protected override async onOpen(): Promise<void> {
    await super.onOpen();
    this.render();
  }

  protected override async onClose(): Promise<void> {
    this.cancelActiveTranslation();
    this.generation += 1;
    this.renderComponent?.unload();
    this.renderComponent = null;
    await super.onClose();
  }

  private async loadCache(translateIfMissing: boolean): Promise<void> {
    const generation = this.generation;
    const file = this.app.vault.getAbstractFileByPath(this.sourcePath);
    if (!(file instanceof TFile)) {
      this.sourceMissing = true;
      this.entry = await this.plugin.cache.latest(this.plugin.settings.cacheNamespace, this.sourcePath);
      if (generation === this.generation) this.render();
      return;
    }
    this.sourceMissing = false;
    const source = await this.app.vault.cachedRead(file);
    const context = this.plugin.createCacheContext(file.path, await sha256(source));
    const lookup = await this.plugin.cache.lookup(context);
    if (generation !== this.generation) return;
    this.entry = lookup.exact ?? lookup.stale;
    this.stale = !lookup.exact && Boolean(lookup.stale);
    this.render();
    if (!this.entry && translateIfMissing) await this.translateCurrent();
  }

  private async translateCurrent(): Promise<void> {
    if (this.translating || this.sourceMissing) return;
    const file = this.app.vault.getAbstractFileByPath(this.sourcePath);
    if (!(file instanceof TFile)) {
      this.sourceMissing = true;
      this.render();
      return;
    }
    const config = this.plugin.getActiveProviderConfig();
    const provider = this.plugin.providers[config.id];
    const apiKey = config.secretId ? this.app.secretStorage.getSecret(config.secretId) : null;
    const validation = provider.validateConfig(config, apiKey);
    if (validation) {
      this.errorMessage = `${t("configureProvider")} ${validation}`;
      this.render();
      return;
    }

    const generation = ++this.generation;
    const abortController = new AbortController();
    this.abortController = abortController;
    this.translating = true;
    this.partialMarkdown = "";
    this.errorMessage = "";
    this.render();
    try {
      const source = await this.app.vault.cachedRead(file);
      const sourceHash = await sha256(source);
      const context = this.plugin.createCacheContext(file.path, sourceHash);
      const result = await translateMarkdown(
        source,
        getEffectiveTargetLanguage(this.plugin.settings),
        provider,
        config,
        apiKey,
        partialMarkdown => {
          if (generation !== this.generation) return;
          this.partialMarkdown = partialMarkdown;
          this.schedulePartialRender();
        },
        abortController.signal,
        () => generation === this.generation
      );
      if (generation !== this.generation) return;
      const entry = await this.plugin.cache.put(context, result.markdown, result.usage);
      if (generation !== this.generation) return;
      this.entry = entry;
      this.stale = false;
      this.partialMarkdown = "";
    } catch (error) {
      if (generation !== this.generation) return;
      this.partialMarkdown = "";
      this.errorMessage = error instanceof Error ? error.message : t("unknownError");
    } finally {
      if (generation === this.generation) {
        this.clearPartialRenderTimer();
        if (this.abortController === abortController) this.abortController = null;
        this.translating = false;
        this.render();
      }
    }
  }

  private render(): void {
    const container = this.contentEl;
    this.renderComponent?.unload();
    this.renderComponent = null;
    container.empty();
    container.addClass("translate-view");

    const toolbar = container.createDiv({ cls: "translate-view__toolbar" });
    const translateButton = new ButtonComponent(toolbar)
      .setButtonText(this.entry ? t("retranslate") : t("translate"))
      .setCta()
      .setDisabled(this.translating || this.sourceMissing)
      .onClick(() => { void this.translateCurrent(); });
    translateButton.buttonEl.addClass("translate-view__button");

    if (this.translating) {
      new ButtonComponent(toolbar)
        .setButtonText(t("stopTranslation"))
        .setWarning()
        .onClick(() => this.stopTranslation());
    }

    if (this.entry) {
      new ButtonComponent(toolbar)
        .setButtonText(t("copyMarkdown"))
        .onClick(() => { void this.copyMarkdown(); });
      new ButtonComponent(toolbar)
        .setButtonText(t("deleteCache"))
        .setWarning()
        .onClick(() => { void this.deleteCache(); });
    }

    const status = container.createDiv({ cls: "translate-view__status" });
    if (this.translating) {
      status.setText(t("translating"));
    } else if (this.entry) {
      status.setText(t("status", {
        provider: this.plugin.providerDisplayName(this.entry.providerId),
        model: this.entry.model,
        date: new Date(this.entry.createdAt).toLocaleString()
      }));
    }

    if (this.sourceMissing) this.notice(container, t("sourceMissing"), "warning");
    else if (this.stale) this.notice(container, t("staleCache"), "warning");
    if (this.errorMessage) {
      const error = this.notice(container, this.errorMessage, "error");
      new ButtonComponent(error).setButtonText(t("retry")).onClick(() => { void this.translateCurrent(); });
      new ButtonComponent(error).setButtonText(t("openSettings")).onClick(() => this.plugin.openSettings());
    }

    const visibleMarkdown = this.translating && this.partialMarkdown
      ? this.partialMarkdown
      : this.entry?.translatedMarkdown;
    if (!visibleMarkdown) {
      if (!this.translating && !this.errorMessage && !this.sourceMissing) {
        container.createDiv({ cls: "translate-view__empty", text: t("notTranslated") });
      }
      return;
    }

    const readingView = container.createDiv({
      cls: "translate-view__markdown markdown-reading-view"
    });
    const previewView = readingView.createDiv({
      cls: "markdown-preview-view markdown-rendered node-insert-event"
    });
    this.syncReadingViewClasses(previewView);
    const previewSizer = previewView.createDiv({
      cls: "markdown-preview-sizer markdown-preview-section"
    });
    this.renderComponent = new Component();
    this.renderComponent.load();
    void MarkdownRenderer.render(this.app, visibleMarkdown, previewSizer, this.sourcePath, this.renderComponent);
  }

  private syncReadingViewClasses(previewView: HTMLElement): void {
    const sourceView = this.app.workspace.getLeavesOfType("markdown")
      .map(leaf => leaf.view)
      .find((view): view is MarkdownView => view instanceof MarkdownView && view.file?.path === this.sourcePath);
    const sourcePreview = sourceView?.containerEl.querySelector<HTMLElement>(".markdown-preview-view");
    if (!sourcePreview) return;

    for (const className of [
      "is-readable-line-width",
      "allow-fold-headings",
      "allow-fold-lists",
      "show-indentation-guide",
      "show-properties"
    ]) {
      previewView.toggleClass(className, sourcePreview.hasClass(className));
    }
  }

  private notice(container: HTMLElement, message: string, kind: "warning" | "error"): HTMLElement {
    return container.createDiv({ cls: `translate-view__notice translate-view__notice--${kind}`, text: message });
  }

  private async copyMarkdown(): Promise<void> {
    if (!this.entry) return;
    await navigator.clipboard.writeText(this.entry.translatedMarkdown);
    new Notice(t("copied"));
  }

  private async deleteCache(): Promise<void> {
    if (!this.entry) return;
    await this.plugin.cache.delete(this.entry.id);
    this.entry = null;
    this.stale = false;
    this.render();
    this.plugin.refreshSettingsCacheStats();
    new Notice(t("cacheDeleted"));
  }

  private schedulePartialRender(): void {
    if (this.partialRenderTimer !== null) return;
    this.partialRenderTimer = globalThis.setTimeout(() => {
      this.partialRenderTimer = null;
      if (this.translating) this.render();
    }, 50);
  }

  private clearPartialRenderTimer(): void {
    if (this.partialRenderTimer === null) return;
    globalThis.clearTimeout(this.partialRenderTimer);
    this.partialRenderTimer = null;
  }

  private cancelActiveTranslation(): void {
    this.abortController?.abort();
    this.abortController = null;
    this.translating = false;
    this.partialMarkdown = "";
    this.clearPartialRenderTimer();
  }

  private stopTranslation(): void {
    if (!this.translating) return;
    this.cancelActiveTranslation();
    this.generation += 1;
    this.errorMessage = "";
    this.render();
  }
}

function readSourcePath(state: unknown): string {
  if (typeof state !== "object" || state === null || Array.isArray(state)) return "";
  const sourcePath = (state as Record<string, unknown>).sourcePath;
  return typeof sourcePath === "string" ? sourcePath : "";
}
