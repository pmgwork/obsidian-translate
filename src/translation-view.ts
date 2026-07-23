import { ButtonComponent, Component, ItemView, MarkdownRenderer, MarkdownView, Notice, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type TranslateViewPlugin from "./main";
import { VIEW_TYPE_TRANSLATION } from "./constants";
import { t } from "./i18n";
import { getEffectiveTargetLanguage } from "./settings";
import { buildScrollAnchorPoints, interpolateAnchors, type ScrollAnchorPair, type ScrollAnchorPoints } from "./scroll-sync";
import type { CacheEntry, TranslationViewState } from "./types";
import { sha256 } from "./utils/hash";
import { isMarkdownPath } from "./utils/path";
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
  private markdownPreviewEl: HTMLElement | null = null;
  private markdownSizerEl: HTMLElement | null = null;
  private partialRenderInFlight = false;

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
    if (!isMarkdownPath(sourcePath)) return;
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
    if (!(file instanceof TFile) || !isMarkdownPath(file.path)) {
      this.sourceMissing = true;
      this.entry = await this.plugin.cache.latest(this.plugin.settings.cacheNamespace, this.sourcePath);
      if (generation === this.generation) this.render();
      return;
    }
    this.sourceMissing = false;
    const source = await this.app.vault.cachedRead(file);
    let terms;
    try {
      terms = this.plugin.getTranslationTerms();
      this.errorMessage = "";
    } catch (error) {
      if (generation !== this.generation) return;
      this.errorMessage = error instanceof Error ? error.message : t("unknownError");
      this.render();
      return;
    }
    const context = await this.plugin.createCacheContext(file.path, await sha256(source), terms);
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
    if (!(file instanceof TFile) || !isMarkdownPath(file.path)) {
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
      const terms = this.plugin.getTranslationTerms();
      const context = await this.plugin.createCacheContext(file.path, sourceHash, terms);
      const result = await translateMarkdown(
        source,
        getEffectiveTargetLanguage(this.plugin.settings),
        terms.dictionary,
        terms.protectedTerms,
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
    this.markdownPreviewEl = null;
    this.markdownSizerEl = null;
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
        .setButtonText(t("deleteCache"))
        .setWarning()
        .onClick(() => { void this.deleteCache(); });
      new ButtonComponent(toolbar)
        .setButtonText(t("copyMarkdown"))
        .onClick(() => { void this.copyMarkdown(); });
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
    this.markdownPreviewEl = previewView;
    this.markdownSizerEl = previewSizer;
    const renderComponent = new Component();
    this.renderComponent = renderComponent;
    renderComponent.load();
    void MarkdownRenderer.render(this.app, visibleMarkdown, previewSizer, this.sourcePath, renderComponent)
      .then(() => {
        if (this.renderComponent === renderComponent && previewView.isConnected) {
          this.setupScrollSync(previewView, renderComponent);
        }
      });
  }

  private syncReadingViewClasses(previewView: HTMLElement): void {
    const sourceView = this.sourceMarkdownView();
    const sourcePreview = sourceView
      ? visibleElement(sourceView.containerEl, ".markdown-preview-view")
      : null;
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

  private setupScrollSync(translationScroller: HTMLElement, component: Component): void {
    const sourceView = this.sourceMarkdownView();
    if (!sourceView) return;
    const sourceScroller = visibleElement(sourceView.containerEl, ".markdown-preview-view, .cm-scroller");
    if (!sourceScroller) return;
    const translationSizer = translationScroller.querySelector<HTMLElement>(".markdown-preview-sizer");
    if (!translationSizer) return;

    let syncing = false;
    let lastDriverIsSource = true;
    let releaseFrame = 0;
    let refreshFrame = 0;
    const sourceOutline = markdownHeadingTexts(sourceView.editor.getValue());
    const translationHeadings = Array.from(
      translationScroller.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")
    );
    const sourceAnchors = new Map<number, number>();
    const basePaddingTop = Number.parseFloat(globalThis.getComputedStyle(translationSizer).paddingTop) || 0;

    const captureSourceAnchors = (): void => {
      const usedIndexes = new Set<number>();
      const scrollerTop = sourceScroller.getBoundingClientRect().top;
      for (const heading of sourceScroller.querySelectorAll<HTMLElement>(
        "h1, h2, h3, h4, h5, h6, .HyperMD-header"
      )) {
        const text = visibleHeadingText(heading);
        const index = sourceOutline.findIndex((outlineHeading, headingIndex) =>
          !usedIndexes.has(headingIndex) && outlineHeading === text
        );
        if (index < 0) continue;
        usedIndexes.add(index);
        sourceAnchors.set(index, headingVisualTop(heading) - scrollerTop + sourceScroller.scrollTop);
      }
    };

    const alignFirstHeading = (): void => {
      const sourceOffset = sourceAnchors.get(0);
      const translationHeading = translationHeadings[0];
      if (sourceOffset === undefined || !translationHeading) return;
      const currentPaddingTop = Number.parseFloat(globalThis.getComputedStyle(translationSizer).paddingTop) || 0;
      const translationOffsetAtBase = headingScrollOffset(translationHeading, translationScroller)
        - (currentPaddingTop - basePaddingTop);
      const sourceTopAtStart = sourceScroller.getBoundingClientRect().top + sourceOffset;
      const translationTopAtBase = translationScroller.getBoundingClientRect().top + translationOffsetAtBase;
      const paddingTop = basePaddingTop + Math.max(0, sourceTopAtStart - translationTopAtBase);
      if (Math.abs(currentPaddingTop - paddingTop) > 0.5) {
        translationSizer.style.paddingTop = `${paddingTop}px`;
      }
    };

    const anchorPairs = (): ScrollAnchorPoints => {
      const sourceMax = scrollMaximum(sourceScroller);
      const translationMax = scrollMaximum(translationScroller);
      const originDifference = translationScroller.getBoundingClientRect().top
        - sourceScroller.getBoundingClientRect().top;
      const pairs: ScrollAnchorPair[] = Array.from(sourceAnchors.entries())
        .map(([index, sourceOffset]) => {
          const translationHeading = translationHeadings[index];
          return translationHeading
            ? { source: sourceOffset, translation: headingScrollOffset(translationHeading, translationScroller) + originDifference }
            : null;
        })
        .filter((pair): pair is ScrollAnchorPair => pair !== null)
        .sort((a, b) => a.source - b.source);
      return buildScrollAnchorPoints(pairs, sourceMax, translationMax);
    };

    const sync = (fromSource: boolean, refine = true): void => {
      if (syncing) return;
      lastDriverIsSource = fromSource;
      syncing = true;
      captureSourceAnchors();
      alignFirstHeading();
      const pairs = anchorPairs();
      if (fromSource) {
        translationScroller.scrollTop = interpolateAnchors(
          sourceScroller.scrollTop,
          pairs.source,
          pairs.translation,
          scrollMaximum(translationScroller)
        );
      } else {
        sourceScroller.scrollTop = interpolateAnchors(
          translationScroller.scrollTop,
          pairs.translation,
          pairs.source,
          scrollMaximum(sourceScroller)
        );
      }
      globalThis.cancelAnimationFrame(releaseFrame);
      releaseFrame = globalThis.requestAnimationFrame(() => {
        syncing = false;
        if (!fromSource && refine) {
          releaseFrame = globalThis.requestAnimationFrame(() => sync(false, false));
        }
      });
    };
    const scheduleRefresh = (): void => {
      globalThis.cancelAnimationFrame(refreshFrame);
      refreshFrame = globalThis.requestAnimationFrame(() => {
        sourceAnchors.clear();
        sync(lastDriverIsSource);
      });
    };

    component.registerDomEvent(sourceScroller, "scroll", () => sync(true), { passive: true });
    component.registerDomEvent(translationScroller, "scroll", () => sync(false), { passive: true });
    const resizeObserver = new ResizeObserver(scheduleRefresh);
    resizeObserver.observe(sourceScroller.querySelector<HTMLElement>(".cm-sizer, .markdown-preview-sizer") ?? sourceScroller);
    resizeObserver.observe(translationSizer);
    const modeObserver = new MutationObserver(() => {
      const visibleScroller = visibleElement(sourceView.containerEl, ".markdown-preview-view, .cm-scroller");
      if (visibleScroller && visibleScroller !== sourceScroller) this.render();
    });
    modeObserver.observe(sourceView.containerEl, { attributes: true, childList: true, subtree: true });
    component.register(() => {
      resizeObserver.disconnect();
      modeObserver.disconnect();
      globalThis.cancelAnimationFrame(releaseFrame);
      globalThis.cancelAnimationFrame(refreshFrame);
    });
    captureSourceAnchors();
    alignFirstHeading();
    sync(true);
  }

  private sourceMarkdownView(): MarkdownView | undefined {
    return this.app.workspace.getLeavesOfType("markdown")
      .map(leaf => leaf.view)
      .find((view): view is MarkdownView => view instanceof MarkdownView && view.file?.path === this.sourcePath);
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
      if (this.translating) void this.renderPartialMarkdown();
    }, 80);
  }

  private async renderPartialMarkdown(): Promise<void> {
    if (!this.translating || !this.partialMarkdown) return;
    if (this.partialRenderInFlight) {
      this.schedulePartialRender();
      return;
    }
    const preview = this.markdownPreviewEl;
    const currentSizer = this.markdownSizerEl;
    if (!preview || !currentSizer) {
      this.render();
      return;
    }

    this.partialRenderInFlight = true;
    const markdown = this.partialMarkdown;
    const generation = this.generation;
    const nextSizer = document.createElement("div");
    nextSizer.className = "markdown-preview-sizer markdown-preview-section";
    const nextComponent = new Component();
    nextComponent.load();
    let retained = false;
    try {
      await MarkdownRenderer.render(this.app, markdown, nextSizer, this.sourcePath, nextComponent);
      if (!this.canInstallPartialRender(generation, preview)) {
        return;
      }

      const scrollTop = preview.scrollTop;
      this.renderComponent?.unload();
      currentSizer.replaceWith(nextSizer);
      this.renderComponent = nextComponent;
      this.markdownSizerEl = nextSizer;
      preview.scrollTop = scrollTop;
      this.setupScrollSync(preview, nextComponent);
      retained = true;
    } finally {
      if (!retained) nextComponent.unload();
      this.partialRenderInFlight = false;
      if (this.hasNewPartialMarkdown(markdown)) this.schedulePartialRender();
    }
  }

  private canInstallPartialRender(generation: number, preview: HTMLElement): boolean {
    return this.translating && generation === this.generation && preview.isConnected;
  }

  private hasNewPartialMarkdown(renderedMarkdown: string): boolean {
    return this.translating && this.partialMarkdown !== renderedMarkdown;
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

function headingScrollOffset(heading: HTMLElement, scroller: HTMLElement): number {
  return headingVisualTop(heading) - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

function headingVisualTop(heading: HTMLElement): number {
  const livePreviewText = Array.from(heading.querySelectorAll<HTMLElement>(".cm-header:not(.cm-formatting)"))
    .at(-1);
  if (livePreviewText) return livePreviewText.getBoundingClientRect().top;
  const range = document.createRange();
  range.selectNodeContents(heading);
  const rect = range.getBoundingClientRect();
  return rect.height > 0 ? rect.top : heading.getBoundingClientRect().top;
}

function scrollMaximum(scroller: HTMLElement): number {
  return Math.max(0, scroller.scrollHeight - scroller.clientHeight);
}

function visibleElement(container: HTMLElement, selector: string): HTMLElement | null {
  return Array.from(container.querySelectorAll<HTMLElement>(selector))
    .find(element => element.getClientRects().length > 0) ?? null;
}

function markdownHeadingTexts(markdown: string): string[] {
  let inFence = false;
  const headings: string[] = [];
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match?.[1]) headings.push(normalizeHeadingText(match[1]));
  }
  return headings;
}

function visibleHeadingText(heading: HTMLElement): string {
  const livePreviewText = Array.from(heading.querySelectorAll<HTMLElement>(".cm-header:not(.cm-formatting)"))
    .at(-1)?.textContent;
  return normalizeHeadingText(livePreviewText ?? heading.textContent);
}

function normalizeHeadingText(text: string): string {
  return text.replace(/^#{1,6}\s+/, "").replace(/\s+/g, " ").trim();
}
