import { CACHE_MAX_BYTES, CACHE_MAX_ENTRIES } from "../constants";
import type { CacheEntry, CacheLookup, ProviderConfig, TranslatedRange, TranslationUsage } from "../types";
import { byteLength, sha256 } from "../utils/hash";

const DATABASE_NAME = "llm-translate-cache";
const DATABASE_VERSION = 1;
const STORE_NAME = "translations";

export interface CacheContext {
  namespace: string;
  sourcePath: string;
  sourceHash: string;
  targetLanguage: string;
  provider: ProviderConfig;
  promptVersion: number;
  dictionaryHash: string;
  protectedTermsHash: string;
}

export interface CacheStats {
  entries: number;
  bytes: number;
}

export class TranslationCache {
  private databasePromise: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly maxEntries = CACHE_MAX_ENTRIES,
    private readonly maxBytes = CACHE_MAX_BYTES
  ) {}

  async lookup(context: CacheContext): Promise<CacheLookup> {
    const entries = await this.entriesForPath(context.namespace, context.sourcePath);
    const exact = entries.find(entry => matchesContext(entry, context)) ?? null;
    const stale = entries.find(entry => entry.id !== exact?.id) ?? null;
    if (exact) await this.touch(exact);
    else if (stale) await this.touch(stale);
    return { exact, stale };
  }

  async latest(namespace: string, sourcePath: string): Promise<CacheEntry | null> {
    const entry = (await this.entriesForPath(namespace, sourcePath))[0] ?? null;
    if (entry) await this.touch(entry);
    return entry;
  }

  async put(
    context: CacheContext,
    translatedMarkdown: string,
    usage: TranslationUsage,
    translatedRange?: TranslatedRange
  ): Promise<CacheEntry> {
    const now = Date.now();
    const id = await createEntryId(context);
    const entry: CacheEntry = {
      id,
      namespace: context.namespace,
      sourcePath: context.sourcePath,
      sourceHash: context.sourceHash,
      targetLanguage: context.targetLanguage,
      providerId: context.provider.id,
      model: context.provider.model,
      executablePath: context.provider.executablePath,
      promptVersion: context.promptVersion,
      dictionaryHash: context.dictionaryHash,
      protectedTermsHash: context.protectedTermsHash,
      translatedMarkdown,
      translatedRange,
      usage,
      createdAt: now,
      lastAccessedAt: now,
      byteSize: byteLength(translatedMarkdown)
    };
    await this.write(entry);
    await this.prune(context.namespace);
    return entry;
  }

  async delete(id: string): Promise<void> {
    const database = await this.open();
    await transactionDone(database, "readwrite", store => store.delete(id));
  }

  async clear(namespace: string): Promise<void> {
    const entries = await this.allEntries();
    const database = await this.open();
    await transactionComplete(database, "readwrite", store => {
      for (const entry of entries) if (entry.namespace === namespace) store.delete(entry.id);
    });
  }

  async rename(namespace: string, oldPath: string, newPath: string): Promise<void> {
    const entries = await this.entriesForPath(namespace, oldPath);
    const database = await this.open();
    await transactionComplete(database, "readwrite", store => {
      for (const entry of entries) store.put({ ...entry, sourcePath: newPath });
    });
  }

  async stats(namespace: string): Promise<CacheStats> {
    const entries = (await this.allEntries()).filter(entry => entry.namespace === namespace);
    return { entries: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.byteSize, 0) };
  }

  close(): void {
    void this.databasePromise?.then(database => database.close());
    this.databasePromise = null;
  }

  private async touch(entry: CacheEntry): Promise<void> {
    await this.write({ ...entry, lastAccessedAt: Date.now() });
  }

  private async write(entry: CacheEntry): Promise<void> {
    const database = await this.open();
    await transactionDone(database, "readwrite", store => store.put(entry));
  }

  private async entriesForPath(namespace: string, sourcePath: string): Promise<CacheEntry[]> {
    return (await this.allEntries())
      .filter(entry => entry.namespace === namespace && entry.sourcePath === sourcePath)
      .sort((left, right) => right.lastAccessedAt - left.lastAccessedAt);
  }

  private async allEntries(): Promise<CacheEntry[]> {
    const database = await this.open();
    return transactionResult(database, "readonly", store => store.getAll()) as Promise<CacheEntry[]>;
  }

  private async prune(namespace: string): Promise<void> {
    const entries = (await this.allEntries())
      .filter(entry => entry.namespace === namespace)
      .sort((left, right) => right.lastAccessedAt - left.lastAccessedAt);
    let bytes = 0;
    const remove: CacheEntry[] = [];
    entries.forEach((entry, index) => {
      bytes += entry.byteSize;
      if (index >= this.maxEntries || bytes > this.maxBytes) remove.push(entry);
    });
    if (remove.length === 0) return;
    const database = await this.open();
    await transactionComplete(database, "readwrite", store => {
      for (const entry of remove) store.delete(entry.id);
    });
  }

  private open(): Promise<IDBDatabase> {
    this.databasePromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Unable to open the translation cache."));
    });
    return this.databasePromise;
  }
}

// Older CLI cache entries used the endpoint field for the executable path.
function cachedExecutablePath(entry: CacheEntry): string | undefined {
  const saved = entry as unknown as { executablePath?: string; endpoint?: string };
  return saved.executablePath ?? saved.endpoint;
}

function matchesContext(entry: CacheEntry, context: CacheContext): boolean {
  return entry.sourceHash === context.sourceHash
    && entry.targetLanguage === context.targetLanguage
    && entry.providerId === context.provider.id
    && entry.model === context.provider.model
    && cachedExecutablePath(entry) === context.provider.executablePath
    && entry.promptVersion === context.promptVersion
    && entry.dictionaryHash === context.dictionaryHash
    && entry.protectedTermsHash === context.protectedTermsHash;
}

async function createEntryId(context: CacheContext): Promise<string> {
  return sha256(JSON.stringify([
    context.namespace,
    context.sourcePath,
    context.sourceHash,
    context.targetLanguage,
    context.provider.id,
    context.provider.model,
    context.provider.executablePath,
    context.promptVersion,
    context.dictionaryHash,
    context.protectedTermsHash
  ]));
}

function transactionResult(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const request = action(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => resolve(request.result as unknown);
    request.onerror = () => reject(request.error ?? new Error("Translation cache request failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Translation cache transaction was aborted."));
  });
}

function transactionDone(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest
): Promise<void> {
  return transactionResult(database, mode, action).then(() => undefined);
}

function transactionComplete(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    action(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Translation cache transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Translation cache transaction was aborted."));
  });
}
