export type ClaudeHubMode = "answer" | "summarize" | "rewrite" | "plan" | "email" | "risk";

export interface ClaudeHubResult {
  mode: ClaudeHubMode;
  text: string;
  model: string;
  source: "anthropic";
}
