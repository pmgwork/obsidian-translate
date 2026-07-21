import type { ProviderConfig, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, requireArray, requireRecord, requireText, type HttpTransport } from "./http";

export class ChatCompletionsProvider implements TranslationProvider {
  constructor(
    readonly id: TranslationProvider["id"],
    private readonly transport: HttpTransport,
    private readonly missingApiKeyError: string | null
  ) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "A base endpoint is required.";
    if (this.missingApiKeyError && !apiKey) return this.missingApiKeyError;
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null): Promise<TranslationResult> {
    const validation = this.validateConfig(config, apiKey);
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

export class OpenAICompatibleProvider extends ChatCompletionsProvider {
  constructor(transport: HttpTransport) {
    super("openai-compatible", transport, null);
  }
}
