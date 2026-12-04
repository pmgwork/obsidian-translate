import type { ProviderId, TranslationProvider } from "../types";
import { CliProvider } from "./cli";

export function createProviders(): Record<ProviderId, TranslationProvider> {
  return {
    "claude-cli": new CliProvider("claude-cli"),
    "codex-cli": new CliProvider("codex-cli"),
    "antigravity-cli": new CliProvider("antigravity-cli")
  };
}
