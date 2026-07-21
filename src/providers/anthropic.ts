import type { ProviderConfig, TranslationOptions, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, ProviderError, requireArray, requireRecord, requireText, type HttpTransport, type SseTransport } from "./http";

export class AnthropicProvider implements TranslationProvider {
  readonly id = "anthropic" as const;

  constructor(private readonly transport: HttpTransport, private readonly sseTransport?: SseTransport) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "An endpoint is required.";
    if (!apiKey) return "An Anthropic API key is required.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null, options?: TranslationOptions): Promise<TranslationResult> {
    const validation = this.validateConfig(config, apiKey);
    if (validation) throw new Error(validation);
    if (this.sseTransport && options?.onPartial) {
      return this.translateStreaming(request, config, apiKey, options);
    }
    const response = await postJsonWithRetry(this.transport, {
      url: config.endpoint,
      headers: {
        "x-api-key": apiKey ?? "",
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 16_384,
        system: TRANSLATION_SYSTEM_PROMPT,
        messages: [{ role: "user", content: createUserPrompt(request) }]
      })
    });
    const root = requireRecord(response.json);
    const parts: string[] = [];
    for (const content of requireArray(root.content)) {
      const part = requireRecord(content);
      if (part.type === "text" && typeof part.text === "string") parts.push(part.text);
    }
    const usage = root.usage === undefined ? {} : requireRecord(root.usage);
    return {
      text: requireText(parts.join("")),
      model: config.model,
      usage: { inputTokens: optionalNumber(usage.input_tokens), outputTokens: optionalNumber(usage.output_tokens) },
      completedAt: Date.now()
    };
  }

  private async translateStreaming(
    request: TranslationRequest,
    config: ProviderConfig,
    apiKey: string | null,
    options: TranslationOptions
  ): Promise<TranslationResult> {
    let text = "";
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;
    await this.sseTransport?.({
      url: config.endpoint,
      headers: {
        "x-api-key": apiKey ?? "",
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: config.model,
        stream: true,
        max_tokens: 16_384,
        system: TRANSLATION_SYSTEM_PROMPT,
        messages: [{ role: "user", content: createUserPrompt(request) }]
      })
    }, event => {
      const root = parseAnthropicEvent(event.data);
      if (root.type === "content_block_delta") {
        const delta = requireRecord(root.delta);
        if (delta.type === "text_delta" && typeof delta.text === "string") {
          text += delta.text;
          options.onPartial?.(text);
        }
      } else if (root.type === "message_start") {
        const message = requireRecord(root.message);
        const usage = requireRecord(message.usage);
        inputTokens = optionalNumber(usage.input_tokens);
      } else if (root.type === "message_delta") {
        const usage = requireRecord(root.usage);
        outputTokens = optionalNumber(usage.output_tokens);
      } else if (root.type === "error") {
        const error = requireRecord(root.error);
        throw new ProviderError(typeof error.message === "string" ? error.message : "The provider stream failed.");
      }
    }, options.signal);
    return {
      text: requireText(text),
      model: config.model,
      usage: { inputTokens, outputTokens },
      completedAt: Date.now()
    };
  }
}

function parseAnthropicEvent(data: string): Record<string, unknown> {
  try {
    return requireRecord(JSON.parse(data) as unknown);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("The provider returned an invalid stream event.");
  }
}
