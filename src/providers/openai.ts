import type { ProviderConfig, TranslationOptions, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, ProviderError, requireArray, requireRecord, requireText, type HttpTransport, type SseTransport } from "./http";

export class OpenAIProvider implements TranslationProvider {
  readonly id = "openai" as const;

  constructor(private readonly transport: HttpTransport, private readonly sseTransport?: SseTransport) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "An endpoint is required.";
    if (!apiKey) return "An OpenAI API key is required.";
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
      headers: { Authorization: `Bearer ${apiKey ?? ""}` },
      body: JSON.stringify({
        model: config.model,
        input: [
          { role: "system", content: [{ type: "input_text", text: TRANSLATION_SYSTEM_PROMPT }] },
          { role: "user", content: [{ type: "input_text", text: createUserPrompt(request) }] }
        ]
      })
    });
    const root = requireRecord(response.json);
    const output = requireArray(root.output);
    const textParts: string[] = [];
    for (const item of output) {
      const message = requireRecord(item);
      if (message.type !== "message") continue;
      for (const content of requireArray(message.content)) {
        const part = requireRecord(content);
        if (part.type === "output_text" && typeof part.text === "string") textParts.push(part.text);
      }
    }
    const usage = root.usage === undefined ? {} : requireRecord(root.usage);
    return {
      text: requireText(textParts.join("")),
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
    let usage: Record<string, unknown> = {};
    await this.sseTransport?.({
      url: config.endpoint,
      headers: { Authorization: `Bearer ${apiKey ?? ""}` },
      body: JSON.stringify({
        model: config.model,
        stream: true,
        input: [
          { role: "system", content: [{ type: "input_text", text: TRANSLATION_SYSTEM_PROMPT }] },
          { role: "user", content: [{ type: "input_text", text: createUserPrompt(request) }] }
        ]
      })
    }, event => {
      const root = parseStreamEvent(event.data);
      if (!root) return;
      if (root.type === "response.output_text.delta" && typeof root.delta === "string") {
        text += root.delta;
        options.onPartial?.(text);
      } else if (root.type === "response.completed") {
        const response = requireRecord(root.response);
        usage = response.usage === undefined ? {} : requireRecord(response.usage);
      } else if (root.type === "response.failed" || root.type === "error") {
        throw new ProviderError(streamErrorMessage(root));
      }
    }, options.signal);
    return {
      text: requireText(text),
      model: config.model,
      usage: { inputTokens: optionalNumber(usage.input_tokens), outputTokens: optionalNumber(usage.output_tokens) },
      completedAt: Date.now()
    };
  }
}

function parseStreamEvent(data: string): Record<string, unknown> | null {
  if (data === "[DONE]") return null;
  try {
    return requireRecord(JSON.parse(data) as unknown);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("The provider returned an invalid stream event.");
  }
}

function streamErrorMessage(root: Record<string, unknown>): string {
  if (typeof root.message === "string") return root.message;
  if (root.error !== undefined) {
    const error = requireRecord(root.error);
    if (typeof error.message === "string") return error.message;
  }
  return "The provider stream failed.";
}
