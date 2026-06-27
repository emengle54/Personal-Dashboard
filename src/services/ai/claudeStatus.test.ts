import { describe, expect, it } from "vitest";
import { claudeUnavailableLabel, isClaudeReady } from "./claudeStatus";
import type { OpenAiConnectionStatus } from "../../types";

const baseStatus: OpenAiConnectionStatus = {
  configured: true,
  ready: true,
  model: "claude-sonnet-4-6",
  source: "settings",
  label: "Claude API is ready."
};

describe("claudeStatus", () => {
  it("treats ready as the only enablement signal", () => {
    expect(isClaudeReady(baseStatus)).toBe(true);
    expect(isClaudeReady({ ...baseStatus, ready: false })).toBe(false);
    expect(isClaudeReady({ ...baseStatus, configured: false, ready: false, source: "missing" })).toBe(false);
    expect(isClaudeReady(undefined)).toBe(false);
  });

  it("returns a useful unavailable label", () => {
    expect(claudeUnavailableLabel(undefined)).toContain("has not loaded");
    expect(claudeUnavailableLabel({ ...baseStatus, label: "Paste an Anthropic key." })).toBe("Paste an Anthropic key.");
  });
});
