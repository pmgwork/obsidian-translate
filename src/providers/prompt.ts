import type { TranslationRequest } from "../types";

export const TRANSLATION_SYSTEM_PROMPT = `You are a precise Markdown translator. Translate only natural-language prose into the requested target language.
Preserve Markdown syntax, whitespace structure, and every placeholder matching {{TVP_*}} exactly, including its spelling and count.
Do not add explanations, fences, summaries, or commentary. Return only the translated Markdown fragment.`;

export function createUserPrompt(request: TranslationRequest): string {
  const context = request.headingContext ? `\nSection context: ${request.headingContext}` : "";
  return `Target language: ${request.targetLanguage}${context}\n\nMarkdown fragment:\n${request.text}`;
}
