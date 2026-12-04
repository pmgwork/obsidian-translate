import { resolveCliExecutable } from "./executable";
import { Platform } from "obsidian";
import type { ProviderConfig, ProviderId, TranslationOptions, TranslationProvider, TranslationRequest, TranslationResult } from "../types";
import { optionalNumber, ProviderError, requireRecord, requireText } from "./common";
import { createUserPrompt, TRANSLATION_SYSTEM_PROMPT } from "./prompt";

export interface CliRequest {
  command: string;
  args: string[];
  input: string;
}
export type CliTransport = (request: CliRequest, onEvent: (event: Record<string, unknown>) => void, signal?: AbortSignal) => Promise<void>;

// Load Node only when starting a translation.
export const desktopCliTransport: CliTransport = async (request, onEvent, signal) => {
  if (signal?.aborted) throw new DOMException("Translation stopped.", "AbortError");
  const nodeRequire = (globalThis as unknown as { require?: NodeJS.Require }).require;
  if (!nodeRequire) throw new ProviderError("CLI translation is only available in the desktop app.");
  const { spawn } = nodeRequire("node:child_process") as typeof import("node:child_process");
  const { mkdtemp, rm } = nodeRequire("node:fs/promises") as typeof import("node:fs/promises");
  const os = nodeRequire("node:os") as typeof import("node:os");
  const path = nodeRequire("node:path") as typeof import("node:path");
  const command = await resolveCliExecutable(request.command);
  const cwd = await mkdtemp(path.join(os.tmpdir(), "llm-translate-"));
  try {
    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) { reject(new DOMException("Translation stopped.", "AbortError")); return; }
      const child = spawn(command, request.args, { cwd, shell: false, windowsHide: true, stdio: "pipe" });
      let buffer = "";
      let failure: Error | undefined;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      const stop = (error: Error): void => {
        if (failure) return;
        failure = error;
        child.kill("SIGTERM");
        killTimer = setTimeout(() => { child.kill("SIGKILL"); }, 2000);
      };
      const abort = (): void => { stop(new DOMException("Translation stopped.", "AbortError")); };
      const timeout = setTimeout(() => { stop(new ProviderError("CLI translation timed out.")); }, 5 * 60 * 1000);
      const consume = (line: string): void => {
        if (!line.trim() || failure) return;
        try { onEvent(requireRecord(JSON.parse(line) as unknown)); }
        catch { stop(new ProviderError("The CLI returned an invalid or failed translation event.")); }
      };
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        if (failure) return;
        buffer += chunk;
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          consume(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
        }
        if (buffer.length > 16 * 1024 * 1024) stop(new ProviderError("The CLI output exceeded the translation limit."));
      });
      // Drain diagnostics without exposing prompts, credentials, or local paths.
      child.stderr.resume();
      child.on("error", () => { failure ??= new ProviderError("Could not start the CLI. Check its executable path and installation."); });
      child.stdin.on("error", () => { stop(new ProviderError("Could not send the document to the CLI.")); });
      child.on("close", code => {
        consume(buffer);
        clearTimeout(timeout);
        clearTimeout(killTimer);
        signal?.removeEventListener("abort", abort);
        if (failure) reject(failure);
        else if (code !== 0) reject(new ProviderError(`CLI translation failed (exit ${code ?? "unknown"}). Check CLI login in a terminal.`));
        else resolve();
      });
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
      child.stdin.end(request.input);
    });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
};

export class CliProvider implements TranslationProvider {
  constructor(readonly id: ProviderId, private readonly transport: CliTransport = desktopCliTransport, private readonly desktop = Platform.isDesktopApp) {}

  validateConfig(config: ProviderConfig): string | null {
    if (!this.desktop) return "CLI translation is only available in the desktop app.";
    if (!config.executablePath.trim()) return "A CLI executable path is required.";
    return null;
  }

  async translate(request: TranslationRequest, config: ProviderConfig, options?: TranslationOptions): Promise<TranslationResult> {
    const validation = this.validateConfig(config);
    if (validation) throw new ProviderError(validation);
    const claude = this.id === "claude-cli";
    const antigravity = this.id === "antigravity-cli";
    const args = claude
      ? ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--system-prompt", TRANSLATION_SYSTEM_PROMPT]
      : antigravity
        ? ["--input-format", "stream-json", "--output-format", "stream-json", "--disable-slash-commands", "--sandbox", "--mode", "plan", "--print-timeout", "5m"]
        : ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "--sandbox", "read-only"];
    if (config.model.trim()) args.push("--model", config.model.trim());
    if (this.id === "codex-cli") args.push("-");
    const prompt = claude ? createUserPrompt(request) : `${TRANSLATION_SYSTEM_PROMPT}\nDo not use tools or inspect files. Translate the supplied document directly.\n\n${createUserPrompt(request)}`;
    let text = "";
    const state: { completed: boolean; stepIndex?: number } = { completed: false };
    let model = config.model;
    let usage: Record<string, unknown> = {};
    await this.transport({
      command: config.executablePath.trim(), args,
      input: antigravity ? `${JSON.stringify({ event: "user", message: { content: prompt } })}\n` : prompt
    }, root => {
      if (claude) {
        if (root.type === "system" && typeof root.model === "string") model = root.model;
        if (root.type === "stream_event") {
          const event = requireRecord(root.event);
          if (event.type === "content_block_delta") {
            const delta = requireRecord(event.delta);
            if (delta.type === "text_delta" && typeof delta.text === "string") {
              text += delta.text;
              options?.onPartial?.(text);
            }
          }
        } else if (root.type === "result") {
          if (root.is_error || root.subtype !== "success") throw new ProviderError("Claude translation failed.");
          text = requireText(root.result);
          usage = root.usage === undefined ? {} : requireRecord(root.usage);
          state.completed = true;
          options?.onPartial?.(text);
        }
      } else if (antigravity) {
        if (root.event === "init") {
          const init = requireRecord(root.init);
          if (typeof init.model === "string") model = init.model;
        } else if (root.event === "step_update") {
          const step = requireRecord(root.step_update);
          if (step.step_type === "agent_response" && typeof step.text_delta === "string") {
            if (typeof step.step_index === "number" && step.step_index !== state.stepIndex) {
              state.stepIndex = step.step_index;
              text = "";
            }
            text += step.text_delta;
            options?.onPartial?.(text);
          }
        } else if (root.event === "result") {
          const result = requireRecord(root.result);
          if (result.status !== "SUCCESS") throw new ProviderError("Antigravity translation failed.");
          text = requireText(result.response);
          usage = result.usage === undefined ? {} : requireRecord(result.usage);
          state.completed = true;
          options?.onPartial?.(text);
        }
      } else {
        if (root.type === "error" || root.type === "turn.failed") throw new ProviderError("Codex translation failed.");
        if (root.type === "item.completed" || root.type === "item.updated") {
          const item = requireRecord(root.item);
          if (item.type === "agent_message" && typeof item.text === "string") {
            // Each message is a snapshot, not a delta. Do not concatenate commentary.
            text = item.text;
            options?.onPartial?.(text);
          }
        } else if (root.type === "turn.completed") {
          state.completed = true;
          usage = root.usage === undefined ? {} : requireRecord(root.usage);
        }
      }
    }, options?.signal);
    if (!state.completed) throw new ProviderError("The CLI stream ended before the translation completed.");
    return { text: requireText(text), model, usage: { inputTokens: optionalNumber(usage.input_tokens), outputTokens: optionalNumber(usage.output_tokens) }, completedAt: Date.now() };
  }
}
