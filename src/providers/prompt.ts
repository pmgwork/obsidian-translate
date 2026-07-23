import type { TranslationRequest } from "../types";

export const TRANSLATION_SYSTEM_PROMPT = `You are a precise Markdown translator. Translate only natural-language prose into the requested target language.
Preserve Markdown syntax, whitespace structure, and every placeholder matching {{TVP_*}} exactly, including its spelling and count.
Do not add explanations, fences, summaries, or commentary. Return only the translated Markdown document.`;

export function createUserPrompt(request: TranslationRequest): string {
  const dictionary = request.dictionary.length > 0
    ? `\n\nRequired terminology (translate each source term using its target value whenever it appears in translatable prose):\n${JSON.stringify(request.dictionary)}`
    : "";
  return `Target language: ${request.targetLanguage}${dictionary}\n\nMarkdown document:\n${request.text}`;
}
