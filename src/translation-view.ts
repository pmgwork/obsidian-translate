import { ButtonComponent, Component, DropdownComponent, ItemView, MarkdownRenderer, MarkdownView, Notice, TFile, type HeadingCache, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type LlmTranslatePlugin from "./main";
import { VIEW_TYPE_TRANSLATION } from "./constants";
import { t } from "./i18n";
import { PlaceholderIntegrityError } from "./markdown/protect";
import { createTranslatedRange, FIRST_HEADING_RANGE, readOutlineRange } from "./outline-range";
import { getEffectiveTargetLanguage } from "./settings";
import { alignedContentPaddings, buildBoundedScrollAnchorPoints, buildScrollAnchorPoints, interpolateAnchors, type ScrollAnchorPair, type ScrollAnchorPoints } from "./scroll-sync";
import type { CacheEntry, OutlineRange, TranslationViewState } from "./types";
import { sha256 } from "./utils/hash";
import { isMarkdownPath } from "./utils/path";
import { translateMarkdown } from "./translation-engine";

export class TranslationView extends ItemView {
  private sourcePath = "";
  private outlineRange: OutlineRange = FIRST_HEADING_RANGE;
  private entry: CacheEntry | null = null;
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
  private renderedSourceOutlineKey = "";
  private sourceRefreshPending = false;
  private rangeSelectedByUser = false;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: LlmTranslatePlugin) {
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
    return {
      sourcePath: this.sourcePath,
      range: this.outlineRange
    } satisfies TranslationViewState;
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const path = readSourcePath(state);
    if (path) await this.showSource(path, readOutlineRange(state));
  }

  async showSource(sourcePath: string, range: OutlineRange = FIRST_HEADING_RANGE): Promise<void> {
    if (!isMarkdownPath(sourcePath)) return;
    this.cancelActiveTranslation();
    this.generation += 1;
    this.sourcePath = sourcePath;
    this.outlineRange = range;
    this.rangeSelectedByUser = false;
    this.entry = null;
    this.sourceMissing = false;
    this.partialMarkdown = "";
    this.errorMessage = "";
    await this.loadCache();
  }

  async refreshForChange(): Promise<void> {
    if (!this.sourcePath) return;
    if (this.translating) {
      this.sourceRefreshPending = true;
      return;
    }
    this.generation += 1;
    await this.loadCache(true);
  }

  handleRename(oldPath: string, newPath: string): void {
    if (this.sourcePath !== oldPath) return;
    if (this.translating) {
      this.cancelActiveTranslation();
    }
    this.generation += 1;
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

  private async loadCache(preserveRenderedTranslation = false): Promise<void> {
    const generation = this.generation;
    const file = this.app.vault.getAbstractFileByPath(this.sourcePath);
    if (!(file instanceof TFile) || !isMarkdownPath(file.path)) {
      this.sourceMissing = true;
      const cachedEntry = await this.plugin.cache.latest(
        this.plugin.settings.cacheNamespace,
        this.sourcePath
      );
      if (generation !== this.generation) return;
      this.entry = cachedEntry?.translatedRange ? cachedEntry : null;
      this.render();
      return;
    }
    this.sourceMissing = false;
    const source = await this.app.vault.cachedRead(file);
    if (generation !== this.generation) return;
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
    const context = await this.plugin.createCacheContext(
      file.path,
      await sha256(source),
      terms
    );
    const lookup = await this.plugin.cache.lookup(context);
    if (generation !== this.generation) return;
    const cachedEntry = lookup.exact ?? lookup.stale;
    const cachedRange = cachedEntry?.translatedRange;
    const rangeMatches = cachedRange?.firstHeadingIndex === this.outlineRange.startHeadingIndex
      && cachedRange.firstHeadingIndex + cachedRange.headingCount - 1 === this.outlineRange.endHeadingIndex;
    const nextEntry = cachedRange && (!this.rangeSelectedByUser || rangeMatches) ? cachedEntry : null;
    const canPreserveRenderedTranslation = preserveRenderedTranslation
      && this.markdownPreviewEl?.isConnected
      && this.entry !== null
      && nextEntry !== null
      && this.entry.id === nextEntry.id
      && this.renderedSourceOutlineKey === sourceOutlineKey(source);
    this.entry = nextEntry;
    if (this.entry?.translatedRange && !this.rangeSelectedByUser) {
      this.outlineRange = {
        startHeadingIndex: this.entry.translatedRange.firstHeadingIndex,
        endHeadingIndex: this.entry.translatedRange.firstHeadingIndex
          + Math.max(0, this.entry.translatedRange.headingCount - 1)
      };
    }
    if (canPreserveRenderedTranslation) {
      return;
    }
    this.render();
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
    const validation = provider.validateConfig(config);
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
      const cachedSourceHeadings = this.app.metadataCache.getFileCache(file)?.headings;
      const sourceHeadingOffsets = (cachedSourceHeadings ?? markdownHeadings(source))
        .map(heading => "position" in heading ? heading.position.start.offset : heading.offset ?? 0);
      const translatedRange = createTranslatedRange(
        source.length,
        this.outlineRange,
        sourceHeadingOffsets
      );
      if (!translatedRange) {
        this.errorMessage = t("noHeadings");
        return;
      }
      const terms = this.plugin.getTranslationTerms();
      const context = await this.plugin.createCacheContext(file.path, sourceHash, terms);
      const result = await translateMarkdown(
        source.slice(translatedRange.from, translatedRange.to),
        getEffectiveTargetLanguage(this.plugin.settings),
        terms.dictionary,
        terms.protectedTerms,
        provider,
        config,
        partialMarkdown => {
          if (generation !== this.generation) return;
          this.partialMarkdown = partialMarkdown;
          this.schedulePartialRender();
        },
        abortController.signal,
        () => generation === this.generation
      );
      if (generation !== this.generation) return;
      const entry = await this.plugin.cache.put(context, result.markdown, result.usage, translatedRange);
      if (generation !== this.generation) return;
      this.entry = entry;
      this.partialMarkdown = "";
    } catch (error) {
      if (generation !== this.generation) return;
      this.partialMarkdown = "";
      this.errorMessage = error instanceof PlaceholderIntegrityError
        ? t("unknownError")
        : error instanceof Error ? error.message : t("unknownError");
    } finally {
      if (generation === this.generation) {
        this.clearPartialRenderTimer();
        if (this.abortController === abortController) this.abortController = null;
        this.translating = false;
        if (this.sourceRefreshPending) {
          this.sourceRefreshPending = false;
          this.generation += 1;
          await this.loadCache();
        } else {
          this.render();
        }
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
    container.addClass("llm-translate");

    const toolbar = container.createDiv({ cls: "llm-translate__toolbar" });
    const outlineHeadings = this.outlineHeadings();
    this.renderedSourceOutlineKey = outlineKey(outlineHeadings);
    const rangeControl = toolbar.createDiv({ cls: "llm-translate__outline-range" });
    const outlineOptions = Object.fromEntries(outlineHeadings.map((heading, index) => [
      String(index),
      `${"\u00a0\u00a0".repeat(Math.max(0, heading.level - 1))}${heading.text}`
    ]));
    if (outlineHeadings.length > 0) {
      const startHeadingIndex = Math.min(this.outlineRange.startHeadingIndex, outlineHeadings.length - 1);
      const endHeadingIndex = Math.min(
        Math.max(startHeadingIndex, this.outlineRange.endHeadingIndex),
        outlineHeadings.length - 1
      );
      const startDropdown = new DropdownComponent(rangeControl)
        .addOptions(outlineOptions)
        .setValue(String(startHeadingIndex))
        .setDisabled(this.translating)
        .onChange(value => this.changeOutlineBoundary("start", Number(value)));
      startDropdown.selectEl.setAttribute("aria-label", t("rangeStart"));
      rangeControl.createSpan({
        cls: "llm-translate__range-arrow",
        text: "→",
        attr: { "aria-hidden": "true" }
      });
      const endDropdown = new DropdownComponent(rangeControl)
        .addOptions(outlineOptions)
        .setValue(String(endHeadingIndex))
        .setDisabled(this.translating)
        .onChange(value => this.changeOutlineBoundary("end", Number(value)));
      endDropdown.selectEl.setAttribute("aria-label", t("rangeEnd"));
    } else {
      rangeControl.createSpan({ cls: "llm-translate__range-empty", text: t("noHeadings") });
    }

    const actions = toolbar.createDiv({ cls: "llm-translate__actions" });
    const translateLabel = this.entry ? t("retranslate") : t("translate");
    const translateButton = new ButtonComponent(actions)
      .setIcon(this.entry ? "refresh-cw" : "languages")
      .setTooltip(translateLabel)
      .setClass("llm-translate__toolbar-button")
      .setCta()
      .setDisabled(this.translating || this.sourceMissing || outlineHeadings.length === 0)
      .onClick(() => { void this.translateCurrent(); });
    translateButton.buttonEl.createSpan({ text: translateLabel });
    translateButton.buttonEl.setAttribute("aria-label", translateLabel);

    if (this.entry) {
      const deleteButton = new ButtonComponent(actions)
        .setIcon("trash-2")
        .setTooltip(t("deleteCache"))
        .setClass("llm-translate__toolbar-button")
        .setDisabled(this.translating)
        .onClick(() => { void this.deleteCache(); });
      deleteButton.buttonEl.createSpan({ text: t("deleteCache") });
      deleteButton.buttonEl.setAttribute("aria-label", t("deleteCache"));
    }

    if (this.translating) {
      const stopButton = new ButtonComponent(actions)
        .setIcon("square")
        .setTooltip(t("stopTranslation"))
        .setClass("llm-translate__toolbar-button")
        .setWarning()
        .onClick(() => this.stopTranslation());
      stopButton.buttonEl.createSpan({ text: t("stopTranslation") });
      stopButton.buttonEl.setAttribute("aria-label", t("stopTranslation"));
    }

    if (this.translating) {
      container.createDiv({ cls: "llm-translate__status", text: t("translating") });
    }

    if (this.sourceMissing) this.notice(container, t("sourceMissing"), "warning");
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
        container.createDiv({ cls: "llm-translate__empty", text: t("notTranslated") });
      }
      return;
    }

    const readingView = container.createDiv({
      cls: "llm-translate__markdown markdown-reading-view"
    });
    const previewView = readingView.createDiv({
      cls: "markdown-preview-view markdown-rendered node-insert-event"
    });
    this.syncReadingViewClasses(previewView);
    this.markdownPreviewEl = previewView;
    const previewSizer = previewView.createDiv({
      cls: "markdown-preview-sizer markdown-preview-section"
    });
    this.markdownSizerEl = previewSizer;
    const renderComponent = new Component();
    this.renderComponent = renderComponent;
    renderComponent.load();
    void MarkdownRenderer.render(this.app, visibleMarkdown, previewSizer, this.sourcePath, renderComponent)
      .then(() => {
        if (this.renderComponent === renderComponent && previewView.isConnected) {
          if (!this.translating) {
            this.setupScrollSync(previewView, renderComponent);
          }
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
    const sourceSizer = sourceScroller.querySelector<HTMLElement>(".cm-sizer, .markdown-preview-sizer");
    if (!sourceSizer) return;

    let syncing = false;
    let lastDriverIsSource = true;
    let releaseFrame = 0;
    let refreshFrame = 0;
    const cachedHeadings = sourceView.file
      ? this.app.metadataCache.getFileCache(sourceView.file)?.headings
      : undefined;
    const allSourceHeadings = (cachedHeadings ?? markdownHeadings(sourceView.editor.getValue()))
      .map(headingDescriptor);
    const displayedRange = this.entry?.translatedRange;
    const firstHeadingIndex = displayedRange?.firstHeadingIndex ?? 0;
    const headingCount = displayedRange?.headingCount ?? allSourceHeadings.length;
    const sourceOutline = allSourceHeadings.slice(firstHeadingIndex, firstHeadingIndex + headingCount);
    const nextSourceHeading = allSourceHeadings[firstHeadingIndex + headingCount];
    const translationHeadings = documentHeadings(translationScroller, "h1, h2, h3, h4, h5, h6");
    const headingCountsMatch = sourceOutline.length === translationHeadings.length;
    const sourceAnchors = new Map<number, number>();
    let nextSourceHeadingOffset: number | null = null;
    let viewportStartsAligned = false;
    const sourceInlineMarginTop = sourceScroller.style.marginTop;
    const sourceInlineHeight = sourceScroller.style.height;
    const sourceBaseMarginTop = Number.parseFloat(globalThis.getComputedStyle(sourceScroller).marginTop) || 0;
    const translationBasePaddingTop = Number.parseFloat(globalThis.getComputedStyle(translationSizer).paddingTop) || 0;

    const captureSourceAnchors = (): void => {
      const usedIndexes = new Set<number>();
      const scrollerTop = sourceScroller.getBoundingClientRect().top;
      for (const heading of documentHeadings(
        sourceScroller,
        "h1, h2, h3, h4, h5, h6, .HyperMD-header"
      )) {
        const text = visibleHeadingText(heading);
        const level = visibleHeadingLevel(heading);
        if (nextSourceHeading
          && nextSourceHeadingOffset === null
          && nextSourceHeading.text === text
          && (level === 0 || nextSourceHeading.level === level)) {
          nextSourceHeadingOffset = headingScrollOffset(heading, sourceScroller);
        }
        const candidates = sourceOutline
          .map((outlineHeading, headingIndex) => ({ outlineHeading, headingIndex }))
          .filter(({ outlineHeading, headingIndex }) =>
            !usedIndexes.has(headingIndex)
            && outlineHeading.text === text
            && (level === 0 || outlineHeading.level === level)
          );
        const index = candidates.find(({ headingIndex }) => !sourceAnchors.has(headingIndex))?.headingIndex
          ?? candidates[0]?.headingIndex
          ?? -1;
        if (index < 0) continue;
        usedIndexes.add(index);
        sourceAnchors.set(index, headingVisualTop(heading) - scrollerTop + sourceScroller.scrollTop);
      }
    };

    const alignViewportStarts = (): void => {
      if (viewportStartsAligned) return;
      const currentSourceMargin = Number.parseFloat(globalThis.getComputedStyle(sourceScroller).marginTop) || 0;
      const currentTranslationPadding = Number.parseFloat(globalThis.getComputedStyle(translationSizer).paddingTop) || 0;
      const sourceViewportTopAtBase = sourceScroller.getBoundingClientRect().top
        - (currentSourceMargin - sourceBaseMarginTop);
      const padding = alignedContentPaddings(
        sourceBaseMarginTop,
        translationBasePaddingTop,
        sourceViewportTopAtBase,
        translationScroller.getBoundingClientRect().top + translationBasePaddingTop,
        sourceScroller.clientHeight,
        translationScroller.clientHeight
      );
      if (Math.abs(currentSourceMargin - padding.source) > 0.5) {
        const extraOffset = Math.max(0, padding.source - sourceBaseMarginTop);
        sourceScroller.style.marginTop = `${padding.source}px`;
        sourceScroller.style.height = extraOffset > 0
          ? `calc(100% - ${extraOffset}px)`
          : sourceInlineHeight;
      }
      if (Math.abs(currentTranslationPadding - padding.translation) > 0.5) {
        translationSizer.style.paddingTop = `${padding.translation}px`;
      }
      viewportStartsAligned = true;
      sourceAnchors.clear();
      nextSourceHeadingOffset = null;
      captureSourceAnchors();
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
      if (displayedRange) {
        const sourceStart = Math.min(sourceMax, Math.max(0, sourceAnchors.get(0) ?? 0));
        const sourceEnd = Math.min(
          sourceMax,
          Math.max(
            sourceStart < sourceMax ? sourceStart + 1 : sourceStart,
            nextSourceHeadingOffset === null
              ? sourceMax
              : nextSourceHeadingOffset - sourceScroller.clientHeight
          )
        );
        return buildBoundedScrollAnchorPoints(
          headingCountsMatch ? pairs : [],
          sourceStart,
          sourceEnd,
          0,
          translationMax
        );
      }
      return buildScrollAnchorPoints(headingCountsMatch ? pairs : [], sourceMax, translationMax);
    };

    const sync = (fromSource: boolean, refine = true): void => {
      if (syncing) return;
      lastDriverIsSource = fromSource;
      syncing = true;
      captureSourceAnchors();
      alignViewportStarts();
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
        viewportStartsAligned = false;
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
      sourceScroller.style.marginTop = sourceInlineMarginTop;
      sourceScroller.style.height = sourceInlineHeight;
    });
    captureSourceAnchors();
    alignViewportStarts();
    sync(true);
  }

  private sourceMarkdownView(): MarkdownView | undefined {
    return this.app.workspace.getLeavesOfType("markdown")
      .map(leaf => leaf.view)
      .find((view): view is MarkdownView => view instanceof MarkdownView && view.file?.path === this.sourcePath);
  }

  private outlineHeadings(): { text: string; level: number }[] {
    const file = this.app.vault.getAbstractFileByPath(this.sourcePath);
    const cachedHeadings = file instanceof TFile
      ? this.app.metadataCache.getFileCache(file)?.headings
      : undefined;
    if (cachedHeadings) return cachedHeadings.map(headingDescriptor);
    const sourceView = this.sourceMarkdownView();
    if (!sourceView) return [];
    return markdownHeadings(sourceView.editor.getValue()).map(headingDescriptor);
  }

  private changeOutlineBoundary(boundary: "start" | "end", index: number): void {
    if (!Number.isInteger(index)) return;
    const headingCount = this.outlineHeadings().length;
    if (headingCount === 0) return;
    const boundedIndex = Math.max(0, Math.min(index, headingCount - 1));
    this.generation += 1;
    this.rangeSelectedByUser = true;
    this.outlineRange = boundary === "start"
      ? {
        startHeadingIndex: boundedIndex,
        endHeadingIndex: Math.max(boundedIndex, this.outlineRange.endHeadingIndex)
      }
      : {
        startHeadingIndex: Math.min(this.outlineRange.startHeadingIndex, boundedIndex),
        endHeadingIndex: boundedIndex
    };
    this.entry = null;
    this.partialMarkdown = "";
    this.errorMessage = "";
    this.render();
  }

  private notice(container: HTMLElement, message: string, kind: "warning" | "error"): HTMLElement {
    return container.createDiv({ cls: `llm-translate__notice llm-translate__notice--${kind}`, text: message });
  }

  private async deleteCache(): Promise<void> {
    if (!this.entry || this.translating) return;
    const entry = this.entry;
    const generation = ++this.generation;
    await this.plugin.cache.delete(entry.id);
    if (generation === this.generation && this.entry === entry) {
      this.entry = null;
      this.render();
    }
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
    const currentContentHeight = currentSizer.getBoundingClientRect().height;
    if (currentContentHeight > 0) nextSizer.style.minHeight = `${currentContentHeight}px`;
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
    this.sourceRefreshPending = false;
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

interface HeadingDescriptor {
  heading: string;
  level: number;
  offset?: number;
}

function markdownHeadings(markdown: string): HeadingDescriptor[] {
  let inFence = false;
  const headings: HeadingDescriptor[] = [];
  let offset = 0;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      offset += line.length + 1;
      continue;
    }
    if (!inFence) {
      const match = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (match?.[1] && match[2]) {
        headings.push({ heading: match[2], level: match[1].length, offset });
      }
    }
    offset += line.length + 1;
  }
  return headings;
}

function headingDescriptor(heading: HeadingCache | HeadingDescriptor): { text: string; level: number } {
  return { text: normalizeHeadingText(heading.heading), level: heading.level };
}

function sourceOutlineKey(markdown: string): string {
  return outlineKey(markdownHeadings(markdown).map(headingDescriptor));
}

function outlineKey(headings: { text: string; level: number }[]): string {
  return JSON.stringify(headings);
}

function documentHeadings(container: HTMLElement, selector: string): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(selector))
    .filter(heading => !heading.closest(".internal-embed, .markdown-embed, .file-embed"));
}

function visibleHeadingText(heading: HTMLElement): string {
  const livePreviewText = Array.from(heading.querySelectorAll<HTMLElement>(".cm-header:not(.cm-formatting)"))
    .at(-1)?.textContent;
  return normalizeHeadingText(livePreviewText ?? heading.textContent);
}

function visibleHeadingLevel(heading: HTMLElement): number {
  const tagLevel = /^H([1-6])$/.exec(heading.tagName)?.[1];
  if (tagLevel) return Number(tagLevel);
  for (let level = 1; level <= 6; level += 1) {
    if (heading.classList.contains(`HyperMD-header-${level}`)) return level;
  }
  return 0;
}

function normalizeHeadingText(text: string): string {
  return text.replace(/^#{1,6}\s+/, "").replace(/\s+/g, " ").trim();
}
