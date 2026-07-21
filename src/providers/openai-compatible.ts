import type { ProviderConfig, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, requireArray, requireRecord, requireText, type HttpTransport } from "./http";

export class OpenAICompatibleProvider implements TranslationProvider {
  readonly id = "openai-compatible" as const;

  constructor(private readonly transport: HttpTransport) {}

  validateConfig(config: ProviderConfig): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "A base endpoint is required.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null): Promise<TranslationResult> {
    const validation = this.validateConfig(config);
    if (validation) throw new Error(validation);
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const response = await postJsonWithRetry(this.transport, {
      url: `${config.endpoint.replace(/\/+$/, "")}/chat/completions`,
      headers,
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        messages: [
          { role: "system", content: TRANSLATION_SYSTEM_PROMPT },
          { role: "user", content: createUserPrompt(request) }
        ]
      })
    });
    const root = requireRecord(response.json);
    const first = requireRecord(requireArray(root.choices)[0]);
    const message = requireRecord(first.message);
    const usage = root.usage === undefined ? {} : requireRecord(root.usage);
    return {
      text: requireText(message.content),
      model: config.model,
      usage: { inputTokens: optionalNumber(usage.prompt_tokens), outputTokens: optionalNumber(usage.completion_tokens) },
      completedAt: Date.now()
    };
  }
}
