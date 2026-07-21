import { requestUrl, type RequestUrlParam } from "obsidian";

export interface HttpResponse {
  status: number;
  json: unknown;
  text: string;
}

export type HttpTransport = (request: RequestUrlParam) => Promise<HttpResponse>;

export interface SseRequest {
  url: string;
  headers?: Record<string, string>;
  body: string;
}

export interface SseEvent {
  event?: string;
  data: string;
}

export type SseTransport = (
  request: SseRequest,
  onEvent: (event: SseEvent) => void,
  signal?: AbortSignal
) => Promise<void>;

interface DesktopRequire {
  (id: "node:http"): typeof import("node:http");
  (id: "node:https"): typeof import("node:https");
}

export const obsidianTransport: HttpTransport = async request => {
  const response = await requestUrl({ ...request, throw: false });
  return {
    status: response.status,
    json: response.json as unknown,
    text: response.text
  };
};

export class ProviderError extends Error {
  readonly status?: number;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = "ProviderError";
    this.status = options.status;
    this.retryable = options.retryable ?? false;
  }
}

export class SseParser {
  private buffer = "";

  push(chunk: string): SseEvent[] {
    this.buffer += chunk;
    const events: SseEvent[] = [];
    for (;;) {
      const match = /\r?\n\r?\n/.exec(this.buffer);
      if (!match) break;
      const block = this.buffer.slice(0, match.index);
      this.buffer = this.buffer.slice(match.index + match[0].length);
      const event = parseSseBlock(block);
      if (event) events.push(event);
    }
    return events;
  }

  finish(): SseEvent[] {
    const block = this.buffer;
    this.buffer = "";
    const event = parseSseBlock(block);
    return event ? [event] : [];
  }
}

export const desktopSseTransport: SseTransport = async (request, onEvent, signal) => {
  const url = new URL(request.url);
  const nodeRequire = (globalThis as unknown as { require?: DesktopRequire }).require;
  if (!nodeRequire) throw new ProviderError("Desktop streaming is unavailable in this Obsidian environment.");
  const requestFn: typeof import("node:https").request = url.protocol === "http:"
    ? nodeRequire("node:http").request
    : nodeRequire("node:https").request;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown): void => {
      if (settled) return;
      settled = true;
      if (error === undefined) resolve();
      else reject(error instanceof Error ? error : new ProviderError(messageFromUnknown(error)));
    };
    const body = request.body;
    const nodeRequest = requestFn(url, {
      method: "POST",
      signal,
      headers: {
        Accept: "text/event-stream",
        "Accept-Encoding": "identity",
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
        ...request.headers
      }
    }, response => {
      const status = response.statusCode ?? 0;
      response.setEncoding("utf8");
      if (status < 200 || status >= 300) {
        response.resume();
        response.on("end", () => finish(new ProviderError(safeHttpMessage(status), {
          status,
          retryable: status === 429 || status >= 500
        })));
        return;
      }

      const parser = new SseParser();
      response.on("data", (chunk: string) => {
        try {
          for (const event of parser.push(chunk)) onEvent(event);
        } catch (error) {
          response.destroy();
          finish(error);
        }
      });
      response.on("end", () => {
        try {
          for (const event of parser.finish()) onEvent(event);
          finish();
        } catch (error) {
          finish(error);
        }
      });
      response.on("error", finish);
      response.on("aborted", () => finish(new ProviderError("The provider stream ended unexpectedly.", { retryable: true })));
    });
    nodeRequest.on("error", finish);
    nodeRequest.end(body);
  });
};

export async function postJsonWithRetry(
  transport: HttpTransport,
  request: Omit<RequestUrlParam, "method" | "contentType" | "throw">,
  maxRetries = 2
): Promise<HttpResponse> {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let response: HttpResponse;
    try {
      response = await transport({
        ...request,
        method: "POST",
        contentType: "application/json",
        throw: false
      });
    } catch (error) {
      if (attempt >= maxRetries) {
        throw new ProviderError(messageFromUnknown(error), { retryable: true });
      }
      await delay(250 * 2 ** attempt);
      continue;
    }

    if (response.status >= 200 && response.status < 300) return response;
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt >= maxRetries) {
      throw new ProviderError(safeHttpMessage(response.status), { status: response.status, retryable });
    }
    await delay(250 * 2 ** attempt);
  }
  throw new ProviderError("The provider request failed.");
}

export function requireRecord(value: unknown, message = "The provider returned an invalid response."): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ProviderError(message);
  }
  return value as Record<string, unknown>;
}

export function requireArray(value: unknown, message = "The provider returned an invalid response."): unknown[] {
  if (!Array.isArray(value)) throw new ProviderError(message);
  return value;
}

export function requireText(value: unknown, message = "The provider returned an empty translation."): string {
  if (typeof value !== "string" || value.trim().length === 0) throw new ProviderError(message);
  return value;
}

export function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function safeHttpMessage(status: number): string {
  if (status === 401 || status === 403) return "Authentication failed. Check the selected API key.";
  if (status === 429) return "The provider rate limit was reached. Try again later.";
  if (status >= 500) return "The provider is temporarily unavailable.";
  return `The provider rejected the request (HTTP ${status}).`;
}

function parseSseBlock(block: string): SseEvent | null {
  let event: string | undefined;
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith(":")) continue;
    if (line.startsWith("event:")) event = line.slice(6).trimStart();
    if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  }
  if (data.length === 0) return null;
  return { event, data: data.join("\n") };
}

function messageFromUnknown(error: unknown): string {
  return error instanceof Error && error.message.trim() ? error.message : "The network request failed.";
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => globalThis.setTimeout(resolve, milliseconds));
}
