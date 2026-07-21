import { Platform } from "obsidian";
import type { ProviderConfig, TranslationProvider, TranslationRequest, TranslationResult } from "../types";

const PRECISIONS = new Set(["4bit", "8bit", "bf16"]);
const CLI_TIMEOUT_MS = 5 * 60 * 1000;
const LANGUAGE_NAMES = new Map([
  ["japanese", "Japanese"],
  ["japanese(easy)", "Japanese(easy)"],
  ["english", "English"],
  ["simplified chinese", "Chinese"],
  ["chinese", "Chinese"],
  ["traditional chinese", "Taiwanese"],
  ["taiwanese", "Taiwanese"],
  ["korean", "Korean"],
  ["arabic", "Arabic"],
  ["italian", "Italian"],
  ["indonesian", "Indonesian"],
  ["dutch", "Dutch"],
  ["spanish", "Spanish"],
  ["thai", "Thai"],
  ["german", "German"],
  ["french", "French"],
  ["vietnamese", "Vietnamese"],
  ["russian", "Russian"]
]);

export interface CliRunRequest {
  command: string;
  args: string[];
  stdin: string;
}

export type CliRunner = (request: CliRunRequest) => Promise<string>;

export class PlamoCliProvider implements TranslationProvider {
  readonly id = "plamo-cli" as const;

  constructor(private readonly run: CliRunner = runCli) {}

  validateConfig(config: ProviderConfig): string | null {
    if (!Platform.isDesktopApp) return "PLaMo Translate CLI is available only in the Obsidian desktop app.";
    if (!config.endpoint.trim()) return "Set the plamo-translate executable path.";
    if (!PRECISIONS.has(config.model)) return "Precision must be 4bit, 8bit, or bf16.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig): Promise<TranslationResult> {
    const targetLanguage = LANGUAGE_NAMES.get(request.targetLanguage.trim().toLowerCase());
    if (!targetLanguage) {
      throw new Error(`PLaMo Translate CLI does not support the target language: ${request.targetLanguage}`);
    }
    const output = await this.run({
      command: config.endpoint.trim(),
      args: ["--to", targetLanguage, "--precision", config.model, "--no-stream"],
      stdin: request.text
    });
    if (!output) throw new Error("PLaMo Translate CLI returned an empty translation.");
    return {
      text: preserveBoundaryWhitespace(request.text, output),
      model: config.model,
      usage: {},
      completedAt: Date.now()
    };
  }
}

async function runCli(request: CliRunRequest): Promise<string> {
  const { spawn } = await import("child_process");
  return new Promise((resolve, reject) => {
    const child = spawn(request.command, request.args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error("PLaMo Translate CLI timed out after 5 minutes. Start `plamo-translate server` and try again."));
    }, CLI_TIMEOUT_MS);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", error => {
      clearTimeout(timeout);
      reject(new Error(`Unable to run PLaMo Translate CLI: ${error.message}`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve(stdout.trim());
        return;
      }
      const detail = stderr.trim() || `process exited with ${signal ? `signal ${signal}` : `code ${code ?? "unknown"}`}`;
      reject(new Error(`PLaMo Translate CLI failed: ${detail}`));
    });
    child.stdin.on("error", error => reject(new Error(`Unable to send text to PLaMo Translate CLI: ${error.message}`)));
    child.stdin.end(request.stdin);
  });
}

function preserveBoundaryWhitespace(source: string, translation: string): string {
  const leading = /^\s*/.exec(source)?.[0] ?? "";
  const trailing = /\s*$/.exec(source)?.[0] ?? "";
  return `${leading}${translation.trim()}${trailing}`;
}
