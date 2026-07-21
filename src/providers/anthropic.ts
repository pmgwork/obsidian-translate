import type { ProviderConfig, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, requireArray, requireRecord, requireText, type HttpTransport } from "./http";

export class AnthropicProvider implements TranslationProvider {
  readonly id = "anthropic" as const;

  constructor(private readonly transport: HttpTransport) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "An endpoint is required.";
    if (!apiKey) return "An Anthropic API key is required.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null): Promise<TranslationResult> {
    const validation = this.validateConfig(config, apiKey);
    if (validation) throw new Error(validation);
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
}
