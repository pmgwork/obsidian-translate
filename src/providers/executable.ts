/** GUI apps may inherit a shorter PATH than terminal sessions. */
export async function resolveCliExecutable(command: string): Promise<string> {
  const trimmed = command.trim();
  if (trimmed.includes("/") || trimmed.includes("\\")) return trimmed;
  const nodeRequire = (globalThis as unknown as { require?: NodeJS.Require }).require;
  if (!nodeRequire) return trimmed;
  const fs = nodeRequire("node:fs/promises") as typeof import("node:fs/promises");
  const os = nodeRequire("node:os") as typeof import("node:os");
  const path = nodeRequire("node:path") as typeof import("node:path");
  const runtime = nodeRequire("node:process") as typeof import("node:process");
  const directories = [
    ...(runtime.env.PATH ?? "").split(path.delimiter).filter(Boolean),
    path.join(os.homedir(), ".local", "bin"),
    "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin",
    path.join(os.homedir(), ".npm-global", "bin")
  ];
  for (const directory of new Set(directories)) {
    const candidate = path.join(directory, trimmed);
    try {
      await fs.access(candidate, runtime.platform === "win32" ? 0 : 1);
      if ((await fs.stat(candidate)).isFile()) return candidate;
    } catch { /* Try the next installation directory. */ }
  }
  return trimmed;
}
