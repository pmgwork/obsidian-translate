import { ChatCompletionsProvider } from "./openai-compatible";
import type { HttpTransport } from "./http";

export class XAIProvider extends ChatCompletionsProvider {
  constructor(transport: HttpTransport) {
    super("xai", transport, "An xAI API key is required.");
  }
}
