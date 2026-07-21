import { ChatCompletionsProvider } from "./openai-compatible";
import type { HttpTransport, SseTransport } from "./http";

export class OpenRouterProvider extends ChatCompletionsProvider {
  constructor(transport: HttpTransport, sseTransport?: SseTransport) {
    super("openrouter", transport, "An OpenRouter API key is required.", sseTransport);
  }
}
