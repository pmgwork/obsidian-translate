export type ProviderId =
  | "openai"
  | "anthropic"
  | "gemini"
  | "openrouter"
  | "xai"
  | "openai-compatible"
  | "plamo-cli";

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
  headingContext?: string;
}

export interface TranslationResult {
  text: string;
  model: string;
  usage: TranslationUsage;
  completedAt: number;
}

export interface TranslationProvider {
  readonly id: ProviderId;
  validateConfig(config: ProviderConfig, apiKey: string | null): string | null;
  translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null): Promise<TranslationResult>;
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
  translatedMarkdown: string;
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
}

export interface TranslationProgress {
  completed: number;
  total: number;
}
