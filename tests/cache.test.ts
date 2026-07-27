import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { TranslationCache, type CacheContext } from "../src/cache/cache";
import type { ProviderConfig } from "../src/types";

const provider: ProviderConfig = {
  id: "openai",
  model: "gpt-5-mini",
  endpoint: "https://api.openai.com/v1/responses",
  secretId: "must-not-be-cached"
};

function context(namespace: string, overrides: Partial<CacheContext> = {}): CacheContext {
  return {
    namespace,
    sourcePath: "Notes/example.md",
    sourceHash: "hash-a",
    targetLanguage: "Japanese",
    provider,
    promptVersion: 1,
    dictionaryHash: "dictionary-a",
    protectedTermsHash: "protected-terms-a",
    ...overrides
  };
}

describe("TranslationCache", () => {
  let cache: TranslationCache;
  let namespace: string;

  beforeEach(() => {
    cache = new TranslationCache(100, 50 * 1024 * 1024);
    namespace = crypto.randomUUID();
  });

  it("returns exact and stale entries without persisting secret IDs", async () => {
    const entry = await cache.put(context(namespace), "こんにちは", { inputTokens: 3 });
    expect(JSON.stringify(entry)).not.toContain("must-not-be-cached");
    const exact = await cache.lookup(context(namespace));
    expect(exact.exact?.translatedMarkdown).toBe("こんにちは");
    expect(exact.stale).toBeNull();

    const stale = await cache.lookup(context(namespace, { sourceHash: "hash-b" }));
    expect(stale.exact).toBeNull();
    expect(stale.stale?.translatedMarkdown).toBe("こんにちは");

    const changedDictionary = await cache.lookup(context(namespace, { dictionaryHash: "dictionary-b" }));
    expect(changedDictionary.exact).toBeNull();
    expect(changedDictionary.stale?.translatedMarkdown).toBe("こんにちは");

    const changedProtectedTerms = await cache.lookup(context(namespace, { protectedTermsHash: "protected-terms-b" }));
    expect(changedProtectedTerms.exact).toBeNull();
    expect(changedProtectedTerms.stale?.translatedMarkdown).toBe("こんにちは");
  });

  it("updates paths on rename and retains deleted-source translations", async () => {
    await cache.put(context(namespace), "translated", {});
    await cache.rename(namespace, "Notes/example.md", "Archive/example.md");
    expect(await cache.latest(namespace, "Notes/example.md")).toBeNull();
    expect((await cache.latest(namespace, "Archive/example.md"))?.translatedMarkdown).toBe("translated");
  });

  it("stores the translated outline range with the cached Markdown", async () => {
    const translatedRange = {
      from: 20,
      to: 80,
      firstHeadingIndex: 1,
      headingCount: 2
    };
    await cache.put(context(namespace), "selected headings", {}, translatedRange);

    expect((await cache.lookup(context(namespace))).exact).toMatchObject({
      translatedMarkdown: "selected headings",
      translatedRange
    });
  });

  it("prunes least-recently-used entries by count", async () => {
    const small = new TranslationCache(2, 50 * 1024 * 1024);
    await small.put(context(namespace, { sourcePath: "one.md", sourceHash: "1" }), "one", {});
    await new Promise(resolve => setTimeout(resolve, 2));
    await small.put(context(namespace, { sourcePath: "two.md", sourceHash: "2" }), "two", {});
    await new Promise(resolve => setTimeout(resolve, 2));
    await small.put(context(namespace, { sourcePath: "three.md", sourceHash: "3" }), "three", {});
    expect((await small.stats(namespace)).entries).toBe(2);
    expect(await small.latest(namespace, "one.md")).toBeNull();
  });

  it("clears only the requested namespace", async () => {
    await cache.put(context(namespace), "one", {});
    await cache.put(context("other", { sourcePath: "other.md" }), "other", {});
    await cache.clear(namespace);
    expect((await cache.stats(namespace)).entries).toBe(0);
    expect((await cache.stats("other")).entries).toBe(1);
  });
});
