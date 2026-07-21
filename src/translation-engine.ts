import type { ProviderConfig, TranslationProgress, TranslationProvider, TranslationUsage } from "./types";
import { splitMarkdown } from "./markdown/chunk";
import { PlaceholderIntegrityError, protectMarkdown, restoreMarkdown, validateChunkPlaceholders } from "./markdown/protect";

export interface EngineResult {
  markdown: string;
  usage: TranslationUsage;
}

export async function translateMarkdown(
  source: string,
  targetLanguage: string,
  provider: TranslationProvider,
  config: ProviderConfig,
  apiKey: string | null,
  onProgress: (progress: TranslationProgress) => void,
  isCurrent: () => boolean
): Promise<EngineResult> {
  const protectedMarkdown = protectMarkdown(source);
  const chunks = splitMarkdown(protectedMarkdown.text);
  const translated: string[] = [];
  let inputTokens = 0;
  let outputTokens = 0;

  onProgress({ completed: 0, total: chunks.length });
  for (let index = 0; index < chunks.length; index += 1) {
    if (!isCurrent()) throw new Error("Translation superseded by a newer request.");
    const chunk = chunks[index];
    if (!chunk) continue;
    let result = await provider.translate({ text: chunk.text, targetLanguage, headingContext: chunk.headingContext }, config, apiKey);
    try {
      validateChunkPlaceholders(chunk.text, result.text, protectedMarkdown.nonce);
    } catch (error) {
      if (!(error instanceof PlaceholderIntegrityError)) throw error;
      result = await provider.translate({ text: chunk.text, targetLanguage, headingContext: chunk.headingContext }, config, apiKey);
      validateChunkPlaceholders(chunk.text, result.text, protectedMarkdown.nonce);
    }
    if (!isCurrent()) throw new Error("Translation superseded by a newer request.");
    translated.push(result.text);
    inputTokens += result.usage.inputTokens ?? 0;
    outputTokens += result.usage.outputTokens ?? 0;
    onProgress({ completed: index + 1, total: chunks.length });
  }

  return {
    markdown: restoreMarkdown(translated.join(""), protectedMarkdown),
    usage: {
      inputTokens: inputTokens || undefined,
      outputTokens: outputTokens || undefined
    }
  };
}
