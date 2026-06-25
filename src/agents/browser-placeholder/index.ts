import type { AgentDefinition } from "../../types";

export const browserPlaceholderAgent: AgentDefinition = {
  id: "browser-agent",
  name: "Chrome / Browser Agent",
  type: "placeholder",
  description: "Future agent for permitted Chrome tab, bookmark, history, and page-context workflows.",
  supportedIntents: ["future_handoff"],
  availableTools: [],
  permissions: ["future_browser_context"],
  status: "planned",
  roadmap: ["Summarize current tab", "Save page context", "Search browser history/bookmarks where permitted"]
};
