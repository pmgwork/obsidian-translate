export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderError";
  }
}

export function requireRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ProviderError("The CLI returned an invalid response.");
  }
  return value as Record<string, unknown>;
}

export function requireText(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) throw new ProviderError("The CLI returned an empty translation.");
  return value;
}

export function optionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
