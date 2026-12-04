import { createRequire } from "node:module";
import { describe, expect, it, vi, afterEach } from "vitest";
import { CliProvider, desktopCliTransport, type CliTransport } from "../src/providers/cli";
import { DEFAULT_PROVIDER_CONFIGS } from "../src/constants";
import { mergeSettings } from "../src/settings";

vi.mock("obsidian", () => ({ Platform: { isDesktopApp: true } }));
afterEach(() => { vi.unstubAllGlobals(); });
const request = { text: "Hello {{TVP_0}}", targetLanguage: "Japanese", dictionary: [{ source: "Hello", target: "こんにちは" }] };
const claudeConfig = DEFAULT_PROVIDER_CONFIGS["claude-cli"];
const codexConfig = DEFAULT_PROVIDER_CONFIGS["codex-cli"];
function fixture(values: Record<string, unknown>[], inspect?: (request: Parameters<CliTransport>[0]) => void): CliTransport {
  return (request, onEvent) => { inspect?.(request); values.forEach(onEvent); return Promise.resolve(); };
}

describe("CLI providers", () => {
  it("streams Claude text deltas and uses the authoritative final result without duplication", async () => {
    const partial = vi.fn();
    const transport = fixture([
      { type: "system", model: "resolved-model" },
      { type: "stream_event", event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "ignore" } } },
      { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "こん" } } },
      { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "にちは" } } },
      { type: "assistant", message: { content: [{ text: "こんにちは" }] } },
      { type: "result", subtype: "success", result: "こんにちは {{TVP_0}}", usage: { input_tokens: 12, output_tokens: 5 } }
    ], req => {
      expect(req.args).toContain("--include-partial-messages");
      expect(req.args.slice(req.args.indexOf("--tools"), req.args.indexOf("--tools") + 2)).toEqual(["--tools", ""]);
      expect(req.input).toContain("{{TVP_0}}");
      expect(req.input).toContain("こんにちは");
    });
    const result = await new CliProvider("claude-cli", transport).translate(request, claudeConfig, { onPartial: partial });
    expect(partial.mock.calls.map(call => call[0] as string)).toEqual(["こん", "こんにちは", "こんにちは {{TVP_0}}"]);
    expect(result.text).toBe("こんにちは {{TVP_0}}");
    expect(result.model).toBe("resolved-model");
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 5 });
  });

  it("uses Codex message snapshots and discards previous commentary", async () => {
    const partial = vi.fn();
    const signal = new AbortController().signal;
    const transport: CliTransport = (req, onEvent, passedSignal) => {
      expect(passedSignal).toBe(signal);
      expect(req.command).toBe("/path with spaces/codex");
      expect(req.args).toContain("read-only");
      expect(req.args).toContain("chosen-model");
      expect(req.args.at(-1)).toBe("-");
      expect(req.input).toContain("precise Markdown translator");
      [
        { type: "item.completed", item: { type: "agent_message", text: "Translating" } },
        { type: "item.updated", item: { type: "agent_message", text: "こん" } },
        { type: "item.completed", item: { type: "agent_message", text: "こんにちは" } },
        { type: "turn.completed", usage: { input_tokens: 20, output_tokens: 3 } }
      ].forEach(onEvent);
      return Promise.resolve();
    };
    const result = await new CliProvider("codex-cli", transport).translate(request, { ...codexConfig, executablePath: "/path with spaces/codex", model: "chosen-model" }, { signal, onPartial: partial });
    expect(result.text).toBe("こんにちは");
    expect(partial).toHaveBeenLastCalledWith("こんにちは");
    expect(result.usage.inputTokens).toBe(20);
  });

  it("rejects unsuccessful, truncated, and empty responses", async () => {
    for (const values of [[], [{ type: "turn.failed" }], [{ type: "turn.completed" }]]) {
      await expect(new CliProvider("codex-cli", fixture(values)).translate(request, codexConfig)).rejects.toThrow();
    }
    await expect(new CliProvider("claude-cli", fixture([{ type: "result", subtype: "error", is_error: true }])).translate(request, claudeConfig)).rejects.toThrow();
  });

  it("streams Antigravity ACTIVE/DONE fragments and finalizes with the result", async () => {
    const partial = vi.fn();
    const signal = new AbortController().signal;
    const transport: CliTransport = (req, onEvent, passedSignal) => {
      expect(passedSignal).toBe(signal);
      expect(req.command).toBe("agy");
      expect(req.args).toContain("stream-json");
      expect(req.args).toContain("--sandbox");
      expect(req.args).toContain("plan");
      expect(req.args).not.toContain("-");
      expect(req.args).not.toContain("--dangerously-skip-permissions");
      expect(req.input.endsWith("\n")).toBe(true);
      const input = JSON.parse(req.input) as { event: string; message: { content: string } };
      expect(input.event).toBe("user");
      expect(input.message.content).toContain("{{TVP_0}}");
      expect(input.message.content).toContain("precise Markdown translator");
      [
        { event: "init", init: { model: "resolved-agy-model" } },
        { event: "step_update", step_update: { step_type: "tool", text_delta: "ignored" } },
        { event: "step_update", step_update: { step_type: "agent_response", step_index: 2, state: "DONE", text_delta: "commentary" } },
        { event: "step_update", step_update: { step_type: "agent_response", step_index: 4, state: "ACTIVE", text_delta: "こん" } },
        { event: "step_update", step_update: { step_type: "agent_response", step_index: 4, state: "ACTIVE", text_delta: "にちは" } },
        { event: "step_update", step_update: { step_type: "agent_response", step_index: 4, state: "DONE", text_delta: "\n" } },
        { event: "result", result: { status: "SUCCESS", response: "こんにちは {{TVP_0}}", usage: { input_tokens: 10, output_tokens: 6 } } }
      ].forEach(onEvent);
      return Promise.resolve();
    };
    const result = await new CliProvider("antigravity-cli", transport).translate(request, DEFAULT_PROVIDER_CONFIGS["antigravity-cli"], { signal, onPartial: partial });
    expect(partial.mock.calls.map(call => call[0] as string)).toEqual(["commentary", "こん", "こんにちは", "こんにちは\n", "こんにちは {{TVP_0}}"]);
    expect(result.text).toBe("こんにちは {{TVP_0}}");
    expect(result.model).toBe("resolved-agy-model");
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 6 });
  });

  it("rejects Antigravity failures, incomplete streams, and empty results", async () => {
    for (const values of [
      [{ event: "result", result: { status: "ERROR", response: "partial" } }],
      [{ event: "result", result: { status: "WAITING", response: "partial" } }],
      [{ event: "result", result: { status: "SUCCESS", response: "" } }],
      [{ event: "step_update", step_update: { step_type: "agent_response", text_delta: "partial" } }]
    ]) {
      await expect(new CliProvider("antigravity-cli", fixture(values)).translate(request, DEFAULT_PROVIDER_CONFIGS["antigravity-cli"])).rejects.toThrow();
    }
  });

  it("persists all CLI choices and rejects mobile without starting a process", () => {
    for (const id of ["claude-cli", "codex-cli", "antigravity-cli"] as const) {
      expect(mergeSettings({ activeProvider: id }).activeProvider).toBe(id);
      expect(new CliProvider(id, fixture([]), false).validateConfig(DEFAULT_PROVIDER_CONFIGS[id])).toContain("desktop");
      expect(new CliProvider(id).validateConfig(DEFAULT_PROVIDER_CONFIGS[id])).toBeNull();
    }
  });
});

describe("desktop process transport", () => {
  function setup(): void { vi.stubGlobal("require", createRequire(import.meta.url)); }
  it("parses fragmented UTF-8 JSONL, final lines without newline, and runs outside the vault", async () => {
    setup();
    const received: Record<string, unknown>[] = [];
    await desktopCliTransport({ command: process.execPath, args: ["-e", `process.stdin.resume(); process.stdin.on('end', () => { process.stdout.write('{"text":"こん'); setTimeout(() => process.stdout.write('にちは","cwd":' + JSON.stringify(process.cwd()) + '}'), 10); });`], input: "document" }, event => received.push(event));
    expect(received[0]?.text).toBe("こんにちは");
    expect(received[0]?.cwd).not.toBe(process.cwd());
  });
  it("reports missing executables and nonzero exits without returning stderr", async () => {
    setup();
    await expect(desktopCliTransport({ command: "/does/not/exist", args: [], input: "" }, () => undefined)).rejects.toThrow("Could not start");
    await expect(desktopCliTransport({ command: process.execPath, args: ["-e", "console.error('private-value'); process.exit(2)"], input: "" }, () => undefined)).rejects.toThrow("exit 2");
  });
  it("rejects malformed streams", async () => {
    setup();
    await expect(desktopCliTransport({ command: process.execPath, args: ["-e", "console.log('not json')"], input: "" }, () => undefined)).rejects.toThrow("invalid");
  });
  it("terminates an active process on cancellation", async () => {
    setup();
    const controller = new AbortController();
    const promise = desktopCliTransport({ command: process.execPath, args: ["-e", "console.log('{}'); setInterval(() => undefined, 1000)"], input: "" }, () => controller.abort(), controller.signal);
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });
  it("does not start a pre-cancelled request", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(desktopCliTransport({ command: "unused", args: [], input: "" }, () => undefined, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
