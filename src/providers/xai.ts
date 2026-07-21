import { ChatCompletionsProvider } from "./openai-compatible";
import type { HttpTransport, SseTransport } from "./http";

export class XAIProvider extends ChatCompletionsProvider {
  constructor(transport: HttpTransport, sseTransport?: SseTransport) {
    super("xai", transport, "An xAI API key is required.", sseTransport);
  }
}
