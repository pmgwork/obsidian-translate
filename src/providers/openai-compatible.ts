import type { ProviderConfig, TranslationOptions, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, ProviderError, requireArray, requireRecord, requireText, type HttpTransport, type SseTransport } from "./http";

export class ChatCompletionsProvider implements TranslationProvider {
  constructor(
    readonly id: TranslationProvider["id"],
    private readonly transport: HttpTransport,
    private readonly missingApiKeyError: string | null,
    private readonly sseTransport?: SseTransport
  ) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "A base endpoint is required.";
    if (this.missingApiKeyError && !apiKey) return this.missingApiKeyError;
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null, options?: TranslationOptions): Promise<TranslationResult> {
    const validation = this.validateConfig(config, apiKey);
    if (validation) throw new Error(validation);
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (this.sseTransport && options?.onPartial) {
      return this.translateStreaming(request, config, headers, options);
    }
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

  private async translateStreaming(
    request: TranslationRequest,
    config: ProviderConfig,
    headers: Record<string, string>,
    options: TranslationOptions
  ): Promise<TranslationResult> {
    let text = "";
    let usage: Record<string, unknown> = {};
    await this.sseTransport?.({
      url: `${config.endpoint.replace(/\/+$/, "")}/chat/completions`,
      headers,
      body: JSON.stringify({
        model: config.model,
        stream: true,
        temperature: 0,
        messages: [
          { role: "system", content: TRANSLATION_SYSTEM_PROMPT },
          { role: "user", content: createUserPrompt(request) }
        ]
      })
    }, event => {
      if (event.data === "[DONE]") return;
      const root = parseChatEvent(event.data);
      if (root.error !== undefined) {
        const error = requireRecord(root.error);
        throw new ProviderError(typeof error.message === "string" ? error.message : "The provider stream failed.");
      }
      if (root.usage !== undefined) usage = requireRecord(root.usage);
      const choices = root.choices === undefined ? [] : requireArray(root.choices);
      if (choices.length === 0) return;
      const choice = requireRecord(choices[0]);
      const delta = requireRecord(choice.delta);
      if (typeof delta.content === "string" && delta.content) {
        text += delta.content;
        options.onPartial?.(text);
      }
    }, options.signal);
    return {
      text: requireText(text),
      model: config.model,
      usage: { inputTokens: optionalNumber(usage.prompt_tokens), outputTokens: optionalNumber(usage.completion_tokens) },
      completedAt: Date.now()
    };
  }
}

export class OpenAICompatibleProvider extends ChatCompletionsProvider {
  constructor(transport: HttpTransport, sseTransport?: SseTransport) {
    super("openai-compatible", transport, null, sseTransport);
  }
}

function parseChatEvent(data: string): Record<string, unknown> {
  try {
    return requireRecord(JSON.parse(data) as unknown);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("The provider returned an invalid stream event.");
  }
}
