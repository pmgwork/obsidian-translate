import type { ProviderConfig, TranslationOptions, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, ProviderError, requireArray, requireRecord, requireText, type HttpTransport, type SseTransport } from "./http";

export class GeminiProvider implements TranslationProvider {
  readonly id = "gemini" as const;

  constructor(private readonly transport: HttpTransport, private readonly sseTransport?: SseTransport) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "An endpoint is required.";
    if (!apiKey) return "A Gemini API key is required.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null, options?: TranslationOptions): Promise<TranslationResult> {
    const validation = this.validateConfig(config, apiKey);
    if (validation) throw new Error(validation);
    if (this.sseTransport && options?.onPartial) {
      return this.translateStreaming(request, config, apiKey, options);
    }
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

  private async translateStreaming(
    request: TranslationRequest,
    config: ProviderConfig,
    apiKey: string | null,
    options: TranslationOptions
  ): Promise<TranslationResult> {
    const base = config.endpoint.replace(/\/+$/, "");
    let text = "";
    let usage: Record<string, unknown> = {};
    await this.sseTransport?.({
      url: `${base}/${encodeURIComponent(config.model)}:streamGenerateContent?alt=sse`,
      headers: { "x-goog-api-key": apiKey ?? "" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: TRANSLATION_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: createUserPrompt(request) }] }],
        generationConfig: { temperature: 0 }
      })
    }, event => {
      const root = parseGeminiEvent(event.data);
      if (root.error !== undefined) {
        const error = requireRecord(root.error);
        throw new ProviderError(typeof error.message === "string" ? error.message : "The provider stream failed.");
      }
      if (root.usageMetadata !== undefined) usage = requireRecord(root.usageMetadata);
      if (root.candidates === undefined) return;
      const candidate = requireRecord(requireArray(root.candidates)[0]);
      const content = requireRecord(candidate.content);
      const delta = requireArray(content.parts)
        .map(part => requireRecord(part).text)
        .filter((value): value is string => typeof value === "string")
        .join("");
      if (delta) {
        text += delta;
        options.onPartial?.(text);
      }
    }, options.signal);
    return {
      text: requireText(text),
      model: config.model,
      usage: { inputTokens: optionalNumber(usage.promptTokenCount), outputTokens: optionalNumber(usage.candidatesTokenCount) },
      completedAt: Date.now()
    };
  }
}

function parseGeminiEvent(data: string): Record<string, unknown> {
  try {
    return requireRecord(JSON.parse(data) as unknown);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("The provider returned an invalid stream event.");
  }
}
