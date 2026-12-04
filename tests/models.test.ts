import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CLAUDE_MODELS, listCliModels, parseAntigravityModels, parseCodexModels } from "../src/providers/models";
import { DEFAULT_PROVIDER_CONFIGS } from "../src/constants";
import { resolveCliExecutable } from "../src/providers/executable";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

afterEach(() => vi.unstubAllGlobals());
describe("model discovery", () => {
  it("parses Antigravity tab or space output and ignores headings and diagnostics", () => {
    expect(parseAntigravityModels("Fetching available models...\n\u001b[32mgemini-3.8-flash-high\u001b[0m\tGemini 3.8 Flash (High)\nclaude-sonnet-5-5-low  Claude Sonnet\n")).toEqual([
      { value: "gemini-3.8-flash-high", label: "Gemini 3.8 Flash (High)" },
      { value: "claude-sonnet-5-5-low", label: "Claude Sonnet" }
    ]);
  });
  it("uses Codex model IDs, filters hidden models, and carries pagination", () => {
    expect(parseCodexModels({ data: [
      { id: "picker-id", model: "actual-model", displayName: "Actual model" },
      { model: "hidden", hidden: true }, { model: "fallback-label" }
    ], nextCursor: "page2" })).toEqual({ models: [
      { value: "actual-model", label: "Actual model" }, { value: "fallback-label", label: "fallback-label" }
    ], cursor: "page2" });
    expect(() => parseCodexModels({ data: "bad" })).toThrow();
  });
  it("returns Claude aliases without starting a subprocess", async () => {
    expect(await listCliModels(DEFAULT_PROVIDER_CONFIGS["claude-cli"])).toEqual(CLAUDE_MODELS);
  });
  it("initializes Codex, reads paginated JSONL, and terminates the child", async () => {
    const folder = await mkdtemp(join(tmpdir(), "model-discovery-test-"));
    const executable = join(folder, "codex");
    await writeFile(executable, `#!${process.execPath}
const readline = require('node:readline');
readline.createInterface({input:process.stdin}).on('line', line => {
  const req=JSON.parse(line);
  if(req.method==='initialize') console.log(JSON.stringify({id:req.id,result:{}}));
  if(req.method==='model/list') {
    const page=req.params.cursor ? {data:[{model:'model-b',displayName:'B'}],nextCursor:null} : {data:[{model:'model-a',displayName:'A'}],nextCursor:'next'};
    const text=JSON.stringify({id:req.id,result:page});
    process.stdout.write(text.slice(0,5));
    setTimeout(()=>process.stdout.write(text.slice(5)+'\\n'),5);
  }
});
`, { mode: 0o755 });
    vi.stubGlobal("require", createRequire(import.meta.url));
    try {
      expect(await listCliModels({ ...DEFAULT_PROVIDER_CONFIGS["codex-cli"], executablePath: executable })).toEqual([
        { value: "model-a", label: "A" }, { value: "model-b", label: "B" }
      ]);
    } finally { await rm(folder, { recursive: true, force: true }); }
  });
  it("resolves a CLI installed under the home directory when GUI PATH is empty", async () => {
    const home = await mkdtemp(join(tmpdir(), "cli-path-test-"));
    const localBin = join(home, ".local", "bin");
    await mkdir(localBin, { recursive: true });
    const executable = join(localBin, "agy");
    await writeFile(executable, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const actualRequire = createRequire(import.meta.url);
    vi.stubGlobal("require", (id: string): unknown => {
      if (id === "node:os") return { homedir: () => home };
      if (id === "node:process") return { env: { PATH: "" }, platform: "darwin" };
      return actualRequire(id) as unknown;
    });
    try {
      expect(await resolveCliExecutable("agy")).toBe(executable);
      expect(await resolveCliExecutable("/explicit/path")).toBe("/explicit/path");
    } finally { await rm(home, { recursive: true, force: true }); }
  });
  it("reports a missing executable", async () => {
    vi.stubGlobal("require", createRequire(import.meta.url));
    await expect(listCliModels({ ...DEFAULT_PROVIDER_CONFIGS["antigravity-cli"], executablePath: "/does/not/exist" })).rejects.toThrow("Could not start");
  });
});
