import { describe, expect, it, vi } from "vitest";
import type { WorkspaceLeaf } from "obsidian";
import type LlmTranslatePlugin from "../src/main";
import type { CacheEntry } from "../src/types";
import { TranslationView } from "../src/translation-view";
import { TFile } from "./mocks/ui-obsidian";

vi.mock("obsidian", () => import("./mocks/ui-obsidian"));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function entry(id: string, index = 0): CacheEntry {
  return { id, translatedMarkdown: id, translatedRange: { from: 0, to: 10, firstHeadingIndex: index, headingCount: 1 } } as CacheEntry;
}
interface ViewInternals {
  entry: CacheEntry | null;
  render: () => void;
  outlineHeadings: () => { text: string; level: number }[];
  changeOutlineBoundary: (boundary: "start" | "end", index: number) => void;
  deleteCache: () => Promise<void>;
}
function setup() {
  const cache = {
    latest: vi.fn<() => Promise<CacheEntry | null>>().mockResolvedValue(null),
    lookup: vi.fn().mockResolvedValue({ exact: entry("cached"), stale: null }),
    delete: vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  };
  const vault = {
    getAbstractFileByPath: vi.fn<(path: string) => TFile | null>(path => new TFile(path)),
    cachedRead: vi.fn().mockResolvedValue("# A\ntext\n# B\ntext\n# C\ntext")
  };
  const plugin = {
    settings: { cacheNamespace: "test" }, cache,
    getTranslationTerms: () => ({ dictionary: [], protectedTerms: [] }),
    createCacheContext: vi.fn().mockResolvedValue({}),
    refreshSettingsCacheStats: vi.fn()
  };
  const view = new TranslationView({ app: { vault } } as unknown as WorkspaceLeaf, plugin as unknown as LlmTranslatePlugin);
  const internals = view as unknown as ViewInternals;
  internals.render = vi.fn();
  internals.outlineHeadings = () => ["A", "B", "C"].map(text => ({ text, level: 1 }));
  return { view, internals, cache, vault, plugin };
}

describe("translation view state transitions", () => {
  it("ignores a missing note lookup completed after switching notes", async () => {
    const { view, internals, cache, vault } = setup();
    const pending = deferred<CacheEntry | null>();
    vault.getAbstractFileByPath.mockImplementation(path => path === "missing.md" ? null : new TFile(path));
    cache.latest.mockReturnValueOnce(pending.promise);
    const oldLoad = view.showSource("missing.md");
    await view.showSource("current.md");
    const current = internals.entry;
    pending.resolve(entry("missing"));
    await oldLoad;
    expect(internals.entry).toBe(current);
    expect(view.getState().sourcePath).toBe("current.md");
  });

  it("does not clear a new note when deletion of the previous cache completes", async () => {
    const { view, internals, cache } = setup();
    await view.showSource("old.md");
    const pending = deferred<undefined>();
    cache.delete.mockReturnValueOnce(pending.promise);
    const deleting = internals.deleteCache();
    await view.showSource("new.md");
    const current = internals.entry;
    pending.resolve(undefined);
    await deleting;
    expect(internals.entry).toBe(current);
    expect(cache.delete).toHaveBeenCalledWith("cached");
  });

  it("clears the displayed cache when the same note remains active", async () => {
    const { view, internals } = setup();
    await view.showSource("note.md");
    await internals.deleteCache();
    expect(internals.entry).toBeNull();
  });

  it("preserves a newly selected range after source edits without restoring another range's translation", async () => {
    const { view, internals } = setup();
    await view.showSource("note.md");
    internals.changeOutlineBoundary("start", 1);
    await view.refreshForChange();
    expect(view.getState().range).toEqual({ startHeadingIndex: 1, endHeadingIndex: 1 });
    expect(internals.entry).toBeNull();
  });

  it("restores a cache matching the user's selected range", async () => {
    const { view, internals, cache } = setup();
    await view.showSource("note.md");
    internals.changeOutlineBoundary("start", 1);
    cache.lookup.mockResolvedValue({ exact: entry("matching", 1), stale: null });
    await view.refreshForChange();
    expect(internals.entry?.id).toBe("matching");
  });

  it("invalidates a lookup still in flight when the user selects a range", async () => {
    const { view, internals, cache } = setup();
    const pending = deferred<{ exact: CacheEntry; stale: null }>();
    cache.lookup.mockReturnValueOnce(pending.promise);
    const loading = view.showSource("note.md");
    await vi.waitFor(() => expect(cache.lookup).toHaveBeenCalled());
    internals.changeOutlineBoundary("start", 2);
    pending.resolve({ exact: entry("old"), stale: null });
    await loading;
    expect(internals.entry).toBeNull();
    expect(view.getState().range).toEqual({ startHeadingIndex: 2, endHeadingIndex: 2 });
  });
});
