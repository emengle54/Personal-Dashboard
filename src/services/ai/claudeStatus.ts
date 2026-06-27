import type { OpenAiConnectionStatus } from "../../types";

export function isClaudeReady(status?: OpenAiConnectionStatus): boolean {
  return Boolean(status?.ready);
}

export function claudeUnavailableLabel(status?: OpenAiConnectionStatus): string {
  return status?.label ?? "Claude API status has not loaded yet.";
}
