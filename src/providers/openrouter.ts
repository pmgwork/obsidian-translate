import { ChatCompletionsProvider } from "./openai-compatible";
import type { HttpTransport } from "./http";

export class OpenRouterProvider extends ChatCompletionsProvider {
  constructor(transport: HttpTransport) {
    super("openrouter", transport, "An OpenRouter API key is required.");
  }
}
