import type { ProviderConfig, TranslationDictionaryEntry, TranslationProvider, TranslationUsage } from "./types";
import { PlaceholderIntegrityError, protectMarkdown, restoreMarkdown, restorePartialMarkdown, validatePlaceholders } from "./markdown/protect";

export interface EngineResult {
  markdown: string;
  usage: TranslationUsage;
}

export async function translateMarkdown(
  source: string,
  targetLanguage: string,
  dictionary: TranslationDictionaryEntry[],
  protectedTerms: string[],
  provider: TranslationProvider,
  config: ProviderConfig,
  apiKey: string | null,
  onPartial: (markdown: string) => void,
  signal: AbortSignal | undefined,
  isCurrent: () => boolean
): Promise<EngineResult> {
  if (!isCurrent()) throw new Error("Translation superseded by a newer request.");
  const protectedMarkdown = protectMarkdown(source, protectedTerms);
  const request = { text: protectedMarkdown.text, targetLanguage, dictionary };
  const options = {
    signal,
    onPartial: (text: string): void => {
      if (isCurrent()) onPartial(restorePartialMarkdown(text, protectedMarkdown));
    }
  };
  let result = await provider.translate(request, config, apiKey, options);
  try {
    validatePlaceholders(protectedMarkdown.text, result.text, protectedMarkdown.nonce);
  } catch (error) {
    if (!(error instanceof PlaceholderIntegrityError)) throw error;
    result = await provider.translate(request, config, apiKey, options);
    validatePlaceholders(protectedMarkdown.text, result.text, protectedMarkdown.nonce);
  }
  if (!isCurrent()) throw new Error("Translation superseded by a newer request.");

  return {
    markdown: restoreMarkdown(result.text, protectedMarkdown),
    usage: result.usage
  };
}
