import type { ProviderConfig, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, requireArray, requireRecord, requireText, type HttpTransport } from "./http";

export class GeminiProvider implements TranslationProvider {
  readonly id = "gemini" as const;

  constructor(private readonly transport: HttpTransport) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "An endpoint is required.";
    if (!apiKey) return "A Gemini API key is required.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null): Promise<TranslationResult> {
    const validation = this.validateConfig(config, apiKey);
    if (validation) throw new Error(validation);
    const base = config.endpoint.replace(/\/+$/, "");
    const response = await postJsonWithRetry(this.transport, {
      url: `${base}/${encodeURIComponent(config.model)}:generateContent`,
      headers: { "x-goog-api-key": apiKey ?? "" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: TRANSLATION_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: createUserPrompt(request) }] }],
        generationConfig: { temperature: 0 }
      })
    });
    const root = requireRecord(response.json);
    const candidates = requireArray(root.candidates);
    const first = requireRecord(candidates[0]);
    const content = requireRecord(first.content);
    const textParts = requireArray(content.parts).map(part => requireRecord(part).text).filter((value): value is string => typeof value === "string");
    const usage = root.usageMetadata === undefined ? {} : requireRecord(root.usageMetadata);
    return {
      text: requireText(textParts.join("")),
      model: config.model,
      usage: { inputTokens: optionalNumber(usage.promptTokenCount), outputTokens: optionalNumber(usage.candidatesTokenCount) },
      completedAt: Date.now()
    };
  }
}
