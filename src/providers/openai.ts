import type { ProviderConfig, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";
import { optionalNumber, postJsonWithRetry, requireArray, requireRecord, requireText, type HttpTransport } from "./http";

export class OpenAIProvider implements TranslationProvider {
  readonly id = "openai" as const;

  constructor(private readonly transport: HttpTransport) {}

  validateConfig(config: ProviderConfig, apiKey: string | null): string | null {
    if (!config.model.trim()) return "A model is required.";
    if (!config.endpoint.trim()) return "An endpoint is required.";
    if (!apiKey) return "An OpenAI API key is required.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, apiKey: string | null): Promise<TranslationResult> {
    const validation = this.validateConfig(config, apiKey);
    if (validation) throw new Error(validation);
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
}
