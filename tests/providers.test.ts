import { describe, expect, it, vi } from "vitest";
import { AnthropicProvider } from "../src/providers/anthropic";
import { GeminiProvider } from "../src/providers/gemini";
import { ProviderError, SseParser, postJsonWithRetry, type HttpResponse, type HttpTransport, type SseEvent, type SseRequest, type SseTransport } from "../src/providers/http";
import { OpenAICompatibleProvider } from "../src/providers/openai-compatible";
import { OpenAIProvider } from "../src/providers/openai";
import { OpenRouterProvider } from "../src/providers/openrouter";
import { XAIProvider } from "../src/providers/xai";
import { createUserPrompt } from "../src/providers/prompt";
import type { ProviderConfig, TranslationProvider } from "../src/types";

const request = { text: "# Hello", targetLanguage: "Japanese", dictionary: [] };

function transportReturning(json: unknown, status = 200): { transport: HttpTransport; requests: Parameters<HttpTransport>[0][] } {
  const requests: Parameters<HttpTransport>[0][] = [];
  return {
    requests,
    transport: input => {
      requests.push(input);
      return Promise.resolve({ status, json, text: JSON.stringify(json) });
    }
  };
}

function streamReturning(events: SseEvent[]): { transport: SseTransport; requests: SseRequest[] } {
  const requests: SseRequest[] = [];
  return {
    requests,
    transport: (request, onEvent) => {
      requests.push(request);
      for (const event of events) onEvent(event);
      return Promise.resolve();
    }
  };
}

async function translate(provider: TranslationProvider, config: ProviderConfig, apiKey: string | null = "secret-value") {
  return provider.translate(request, config, apiKey);
}

describe("provider adapters", () => {
  it("includes configured dictionary entries in the translation prompt", () => {
    const prompt = createUserPrompt({
      text: "An agent uses a workspace.",
      targetLanguage: "Japanese",
      dictionary: [{ source: "workspace", target: "ワークスペース" }]
    });
    expect(prompt).toContain('{"source":"workspace","target":"ワークスペース"}');
    expect(prompt).toContain("An agent uses a workspace.");
  });

  it("builds and parses an OpenAI Responses request", async () => {
    const fixture = transportReturning({
      output: [{ type: "message", content: [{ type: "output_text", text: "# こんにちは" }] }],
      usage: { input_tokens: 12, output_tokens: 4 }
    });
    const config: ProviderConfig = { id: "openai", model: "gpt-5-mini", endpoint: "https://api.openai.com/v1/responses", secretId: "openai-key" };
    const result = await translate(new OpenAIProvider(fixture.transport), config);
    expect(result.text).toBe("# こんにちは");
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 4 });
    expect(fixture.requests[0]?.headers?.Authorization).toBe("Bearer secret-value");
    const body = fixture.requests[0]?.body;
    expect(typeof body).toBe("string");
    expect(JSON.parse(typeof body === "string" ? body : "{}")).toMatchObject({ model: "gpt-5-mini" });
  });

  it("builds and parses an Anthropic Messages request", async () => {
    const fixture = transportReturning({ content: [{ type: "text", text: "# こんにちは" }], usage: { input_tokens: 10, output_tokens: 3 } });
    const config: ProviderConfig = { id: "anthropic", model: "claude-haiku-4-5-20251001", endpoint: "https://api.anthropic.com/v1/messages", secretId: "anthropic-key" };
    const result = await translate(new AnthropicProvider(fixture.transport), config);
    expect(result.text).toBe("# こんにちは");
    expect(fixture.requests[0]?.headers?.["x-api-key"]).toBe("secret-value");
  });

  it("builds and parses a Gemini request without placing the key in the URL", async () => {
    const fixture = transportReturning({
      candidates: [{ content: { parts: [{ text: "# こんにちは" }] } }],
      usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3 }
    });
    const config: ProviderConfig = { id: "gemini", model: "gemini-3.1-flash-lite", endpoint: "https://generativelanguage.googleapis.com/v1beta/models", secretId: "gemini-key" };
    const result = await translate(new GeminiProvider(fixture.transport), config);
    expect(result.text).toBe("# こんにちは");
    expect(fixture.requests[0]?.url).not.toContain("secret-value");
    expect(fixture.requests[0]?.headers?.["x-goog-api-key"]).toBe("secret-value");
  });

  it("supports keyless OpenAI-compatible endpoints", async () => {
    const fixture = transportReturning({ choices: [{ message: { content: "# こんにちは" } }], usage: { prompt_tokens: 8, completion_tokens: 3 } });
    const config: ProviderConfig = { id: "openai-compatible", model: "local-model", endpoint: "http://localhost:11434/v1", secretId: "" };
    const result = await translate(new OpenAICompatibleProvider(fixture.transport), config, null);
    expect(result.text).toBe("# こんにちは");
    expect(fixture.requests[0]?.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(fixture.requests[0]?.headers?.Authorization).toBeUndefined();
  });

  const firstClassProviders: {
    name: string;
    provider: (transport: HttpTransport) => TranslationProvider;
    config: ProviderConfig;
    expectedUrl: string;
  }[] = [
    {
      name: "OpenRouter",
      provider: (transport: HttpTransport) => new OpenRouterProvider(transport),
      config: { id: "openrouter", model: "anthropic/claude-haiku-4.5", endpoint: "https://openrouter.ai/api/v1", secretId: "openrouter-key" },
      expectedUrl: "https://openrouter.ai/api/v1/chat/completions"
    },
    {
      name: "xAI",
      provider: (transport: HttpTransport) => new XAIProvider(transport),
      config: { id: "xai", model: "grok-4.5", endpoint: "https://api.x.ai/v1", secretId: "xai-key" },
      expectedUrl: "https://api.x.ai/v1/chat/completions"
    }
  ];

  it.each(firstClassProviders)("supports $name as a first-class provider", async ({ provider, config, expectedUrl }) => {
    const fixture = transportReturning({ choices: [{ message: { content: "# こんにちは" } }], usage: { prompt_tokens: 8, completion_tokens: 3 } });
    const result = await translate(provider(fixture.transport), config);
    expect(result.text).toBe("# こんにちは");
    expect(fixture.requests[0]?.url).toBe(expectedUrl);
    expect(fixture.requests[0]?.headers?.Authorization).toBe("Bearer secret-value");
    expect(provider(fixture.transport).validateConfig(config, null)).toMatch(/API key is required/);
  });

  it("normalizes authentication and empty response errors", async () => {
    const unauthorized = transportReturning({}, 401);
    const config: ProviderConfig = { id: "openai", model: "gpt-5-mini", endpoint: "https://api.openai.com/v1/responses", secretId: "openai-key" };
    await expect(translate(new OpenAIProvider(unauthorized.transport), config)).rejects.toMatchObject({ status: 401, retryable: false });

    const empty = transportReturning({ output: [] });
    await expect(translate(new OpenAIProvider(empty.transport), config)).rejects.toBeInstanceOf(ProviderError);
  });

});

describe("desktop streaming", () => {
  it("parses fragmented SSE events and ignores comments", () => {
    const parser = new SseParser();
    expect(parser.push(": keepalive\r\n\r\nevent: delta\r\ndata: {\"value\":" )).toEqual([]);
    expect(parser.push("1}\r\n\r\ndata: first\ndata: second\n\n")).toEqual([
      { event: "delta", data: "{\"value\":1}" },
      { event: undefined, data: "first\nsecond" }
    ]);
    expect(parser.finish()).toEqual([]);
  });

  it("streams OpenAI Responses text cumulatively", async () => {
    const stream = streamReturning([
      { data: JSON.stringify({ type: "response.output_text.delta", delta: "こん" }) },
      { data: JSON.stringify({ type: "response.output_text.delta", delta: "にちは" }) },
      { data: JSON.stringify({ type: "response.completed", response: { usage: { input_tokens: 10, output_tokens: 3 } } }) }
    ]);
    const partials: string[] = [];
    const config: ProviderConfig = { id: "openai", model: "gpt-5-mini", endpoint: "https://api.openai.com/v1/responses", secretId: "key" };
    const result = await new OpenAIProvider(transportReturning({}).transport, stream.transport)
      .translate(request, config, "secret", { onPartial: text => partials.push(text) });
    expect(partials).toEqual(["こん", "こんにちは"]);
    expect(result).toMatchObject({ text: "こんにちは", usage: { inputTokens: 10, outputTokens: 3 } });
    expect(JSON.parse(stream.requests[0]?.body ?? "{}")).toMatchObject({ stream: true });
  });

  it("streams Anthropic text and usage", async () => {
    const stream = streamReturning([
      { data: JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 12 } } }) },
      { data: JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "翻訳" } }) },
      { data: JSON.stringify({ type: "message_delta", usage: { output_tokens: 2 } }) }
    ]);
    const config: ProviderConfig = { id: "anthropic", model: "claude-haiku-4-5-20251001", endpoint: "https://api.anthropic.com/v1/messages", secretId: "key" };
    const result = await new AnthropicProvider(transportReturning({}).transport, stream.transport)
      .translate(request, config, "secret", { onPartial: () => undefined });
    expect(result).toMatchObject({ text: "翻訳", usage: { inputTokens: 12, outputTokens: 2 } });
  });

  it("streams Gemini response chunks", async () => {
    const stream = streamReturning([
      { data: JSON.stringify({ candidates: [{ content: { parts: [{ text: "翻" }] } }] }) },
      { data: JSON.stringify({ candidates: [{ content: { parts: [{ text: "訳" }] } }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 2 } }) }
    ]);
    const config: ProviderConfig = { id: "gemini", model: "gemini-3.1-flash-lite", endpoint: "https://generativelanguage.googleapis.com/v1beta/models", secretId: "key" };
    const result = await new GeminiProvider(transportReturning({}).transport, stream.transport)
      .translate(request, config, "secret", { onPartial: () => undefined });
    expect(result).toMatchObject({ text: "翻訳", usage: { inputTokens: 8, outputTokens: 2 } });
    expect(stream.requests[0]?.url).toContain(":streamGenerateContent?alt=sse");
  });

  it("streams Chat Completions used by OpenRouter and xAI", async () => {
    const stream = streamReturning([
      { data: JSON.stringify({ choices: [{ delta: { content: "翻" } }] }) },
      { data: JSON.stringify({ choices: [{ delta: { content: "訳" } }], usage: { prompt_tokens: 7, completion_tokens: 2 } }) },
      { data: "[DONE]" }
    ]);
    const config: ProviderConfig = { id: "openrouter", model: "anthropic/claude-haiku-4.5", endpoint: "https://openrouter.ai/api/v1", secretId: "key" };
    const result = await new OpenRouterProvider(transportReturning({}).transport, stream.transport)
      .translate(request, config, "secret", { onPartial: () => undefined });
    expect(result).toMatchObject({ text: "翻訳", usage: { inputTokens: 7, outputTokens: 2 } });
  });
});

describe("HTTP retry policy", () => {
  it("retries 429 and 5xx, but not authentication errors", async () => {
    vi.useFakeTimers();
    const responses: HttpResponse[] = [
      { status: 429, json: {}, text: "" },
      { status: 503, json: {}, text: "" },
      { status: 200, json: { ok: true }, text: "" }
    ];
    const transport = vi.fn<HttpTransport>(() => Promise.resolve(responses.shift() ?? { status: 500, json: {}, text: "" }));
    const promise = postJsonWithRetry(transport, { url: "https://example.com", body: "{}" });
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toMatchObject({ status: 200 });
    expect(transport).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });
});
