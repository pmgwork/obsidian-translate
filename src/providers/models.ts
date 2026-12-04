import { resolveCliExecutable } from "./executable";
import type { ProviderConfig } from "../types";
import { ProviderError, requireRecord } from "./common";

export interface ModelChoice { value: string; label: string }
export const CLAUDE_MODELS: ModelChoice[] = [
  { value: "sonnet", label: "Sonnet" },
  { value: "opus", label: "Opus" },
  { value: "haiku", label: "Haiku" },
  { value: "fable", label: "Fable" }
];

export function parseAntigravityModels(output: string): ModelChoice[] {
  const models: ModelChoice[] = [];
  const plain = output.split("\u001b").map(part => part.replace(/^\[[0-9;]*m/, "")).join("");
  for (const line of plain.split(/\r?\n/)) {
    const match = /^\s*([a-z0-9][a-z0-9._/-]*[a-z0-9])(?:\t+| {2,})(.+?)\s*$/.exec(line);
    if (match?.[1] && match[2]) models.push({ value: match[1], label: match[2] });
  }
  return uniqueModels(models);
}

export function parseCodexModels(result: unknown): { models: ModelChoice[]; cursor: string | null } {
  const root = requireRecord(result);
  if (!Array.isArray(root.data)) throw new ProviderError("Invalid Codex model list.");
  const models: ModelChoice[] = [];
  for (const value of root.data) {
    const entry = requireRecord(value);
    if (entry.hidden === true) continue;
    if (typeof entry.model === "string" && entry.model) {
      models.push({ value: entry.model, label: typeof entry.displayName === "string" ? entry.displayName : entry.model });
    }
  }
  return { models: uniqueModels(models), cursor: typeof root.nextCursor === "string" && root.nextCursor ? root.nextCursor : null };
}

function uniqueModels(models: ModelChoice[]): ModelChoice[] {
  return Array.from(new Map(models.map(model => [model.value, model])).values());
}

export async function listCliModels(config: ProviderConfig): Promise<ModelChoice[]> {
  if (config.id === "claude-cli") return [...CLAUDE_MODELS];
  const nodeRequire = (globalThis as unknown as { require?: NodeJS.Require }).require;
  if (!nodeRequire) throw new ProviderError("Model discovery requires the desktop app.");
  const { spawn } = nodeRequire("node:child_process") as typeof import("node:child_process");
  const os = nodeRequire("node:os") as typeof import("node:os");
  const command = await resolveCliExecutable(config.executablePath);
  const codex = config.id === "codex-cli";
  return new Promise<ModelChoice[]>((resolve, reject) => {
    const child = spawn(command, codex ? ["app-server"] : ["models"], {
      cwd: os.tmpdir(), shell: false, windowsHide: true, stdio: "pipe"
    });
    let output = "";
    let buffer = "";
    const state = { settled: false };
    let closed = false;
    let requestId = 1;
    const models: ModelChoice[] = [];
    const cursors = new Set<string>();
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error): void => {
      if (state.settled) return;
      state.settled = true;
      clearTimeout(timer);
      if (!closed) {
        child.stdin.end();
        child.kill("SIGTERM");
        killTimer = setTimeout(() => { child.kill("SIGKILL"); }, 2000);
      }
      if (error) reject(error);
      else resolve(uniqueModels(models));
    };
    const timer = setTimeout(() => { finish(new ProviderError("Model discovery timed out. Check the CLI login and executable path.")); }, 20000);
    const send = (message: Record<string, unknown>): void => { child.stdin.write(`${JSON.stringify(message)}\n`); };
    const consume = (line: string): void => {
      if (!line.trim() || state.settled) return;
      try {
        const message = requireRecord(JSON.parse(line) as unknown);
        if (message.id !== requestId) return;
        if (message.error !== undefined) { finish(new ProviderError("Could not retrieve the Codex model list.")); return; }
        if (requestId === 1) {
          send({ method: "initialized" });
          requestId++;
          send({ id: requestId, method: "model/list", params: { limit: 100, includeHidden: false } });
        } else {
          const page = parseCodexModels(message.result);
          models.push(...page.models);
          if (page.cursor) {
            if (cursors.has(page.cursor) || cursors.size >= 20) throw new ProviderError("Invalid model pagination.");
            cursors.add(page.cursor);
            requestId++;
            send({ id: requestId, method: "model/list", params: { limit: 100, includeHidden: false, cursor: page.cursor } });
          } else {
            finish(models.length ? undefined : new ProviderError("The CLI returned no models."));
          }
        }
      } catch { finish(new ProviderError("The CLI returned an invalid model list.")); }
    };
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (state.settled) return;
      if (codex) {
        buffer += chunk;
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          consume(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
        }
      } else output += chunk;
      if (buffer.length + output.length > 2 * 1024 * 1024) finish(new ProviderError("Model list exceeded the output limit."));
    });
    child.stderr.resume();
    child.on("error", () => { finish(new ProviderError("Could not start the CLI. Check its executable path.")); });
    child.stdin.on("error", () => { finish(new ProviderError("The CLI model connection failed.")); });
    child.on("close", code => {
      closed = true;
      clearTimeout(killTimer);
      if (state.settled) return;
      if (codex) {
        consume(buffer);
        finish(new ProviderError("Codex model discovery ended unexpectedly."));
      } else if (code === 0) {
        models.push(...parseAntigravityModels(output));
        finish(models.length ? undefined : new ProviderError("The CLI returned no models."));
        // The process has already exited.
        clearTimeout(killTimer);
      } else finish(new ProviderError("Could not retrieve models. Check CLI login in a terminal."));
    });
    if (codex) send({ id: 1, method: "initialize", params: { clientInfo: { name: "obsidian_llm_translate", version: "0.1.1" } } });
    else child.stdin.end();
  });
}
