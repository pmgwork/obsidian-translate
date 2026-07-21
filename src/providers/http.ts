import { requestUrl, type RequestUrlParam } from "obsidian";

export interface HttpResponse {
  status: number;
  json: unknown;
  text: string;
}

export type HttpTransport = (request: RequestUrlParam) => Promise<HttpResponse>;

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

function messageFromUnknown(error: unknown): string {
  return error instanceof Error && error.message.trim() ? error.message : "The network request failed.";
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => globalThis.setTimeout(resolve, milliseconds));
}
