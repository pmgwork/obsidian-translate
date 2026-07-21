import { describe, expect, it, vi } from "vitest";
import { AnthropicProvider } from "../src/providers/anthropic";
import { GeminiProvider } from "../src/providers/gemini";
import { ProviderError, postJsonWithRetry, type HttpResponse, type HttpTransport } from "../src/providers/http";
import { OpenAICompatibleProvider } from "../src/providers/openai-compatible";
import { OpenAIProvider } from "../src/providers/openai";
import { OpenRouterProvider } from "../src/providers/openrouter";
import { PlamoCliProvider, type CliRunRequest, type CliRunner } from "../src/providers/plamo-cli";
import { XAIProvider } from "../src/providers/xai";
import type { ProviderConfig, TranslationProvider } from "../src/types";

const request = { text: "# Hello", targetLanguage: "Japanese", headingContext: "Intro" };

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

async function translate(provider: TranslationProvider, config: ProviderConfig, apiKey: string | null = "secret-value") {
  return provider.translate(request, config, apiKey);
}

describe("provider adapters", () => {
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

  it("preserves chunk boundary whitespace around PLaMo output", async () => {
    const provider = new PlamoCliProvider(() => Promise.resolve("  translated  \n"));
    const config: ProviderConfig = { id: "plamo-cli", model: "4bit", endpoint: "plamo-translate", secretId: "" };
    const result = await provider.translate({ text: "  source\n\n", targetLanguage: "English" }, config);
    expect(result.text).toBe("  translated\n\n");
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

  it("runs PLaMo Translate CLI with stdin and mapped language options", async () => {
    const run = vi.fn(() => Promise.resolve("# こんにちは"));
    const config: ProviderConfig = { id: "plamo-cli", model: "8bit", endpoint: "/opt/bin/plamo-translate", secretId: "" };
    const result = await translate(new PlamoCliProvider(run), config, null);
    expect(result.text).toBe("# こんにちは");
    expect(result.usage).toEqual({});
    expect(run).toHaveBeenCalledWith({
      command: "/opt/bin/plamo-translate",
      args: ["--to", "Japanese", "--precision", "8bit", "--no-stream"],
      stdin: "# Hello"
    });
  });

  it("maps configured language names and rejects unsupported PLaMo targets", async () => {
    const calls: CliRunRequest[] = [];
    const run: CliRunner = input => {
      calls.push(input);
      return Promise.resolve("translated");
    };
    const provider = new PlamoCliProvider(run);
    const config: ProviderConfig = { id: "plamo-cli", model: "4bit", endpoint: "plamo-translate", secretId: "" };
    await provider.translate({ text: "text", targetLanguage: "Simplified Chinese" }, config);
    expect(calls[0]?.args).toContain("Chinese");
    await expect(provider.translate({ text: "text", targetLanguage: "Klingon" }, config))
      .rejects.toThrow("does not support");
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
