export type ProviderId =
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter"
  | "xai"
  | "openai-compatible";

export interface ProviderConfig {
  id: ProviderId;
  model: string;
  endpoint: string;
  secretId: string;
}

export interface TranslationUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface TranslationRequest {
  text: string;
  targetLanguage: string;
  dictionary: TranslationDictionaryEntry[];
}

export interface TranslationDictionaryEntry {
  source: string;
  target: string;
}

export interface TranslationResult {
  text: string;
  model: string;
  usage: TranslationUsage;
  completedAt: number;
}

export interface TranslationOptions {
  onPartial?: (text: string) => void;
  signal?: AbortSignal;
}

export interface TranslationProvider {
  readonly id: ProviderId;
  validateConfig(config: ProviderConfig, apiKey: string | null): string | null;
  translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null, options?: TranslationOptions): Promise<TranslationResult>;
}

export interface CacheEntry {
  id: string;
  namespace: string;
  sourcePath: string;
  sourceHash: string;
  targetLanguage: string;
  providerId: ProviderId;
  model: string;
  endpoint: string;
  promptVersion: number;
  dictionaryHash: string;
  protectedTermsHash: string;
  translatedMarkdown: string;
  translatedRange?: TranslatedRange;
  usage: TranslationUsage;
  createdAt: number;
  lastAccessedAt: number;
  byteSize: number;
}

export interface CacheLookup {
  exact: CacheEntry | null;
  stale: CacheEntry | null;
}

export interface TranslationViewState {
  sourcePath: string;
  range?: OutlineRange;
}

export interface OutlineRange {
  startHeadingIndex: number;
  endHeadingIndex: number;
}

export interface TranslatedRange {
  from: number;
  to: number;
  firstHeadingIndex: number;
  headingCount: number;
}
