import type { AgentDefinition } from "../../types";

export const kodexPlaceholderAgent: AgentDefinition = {
  id: "kodex-agent",
  name: "Kodex Agent",
  type: "placeholder",
  description: "Future handoff agent for the Kodex app. This is distinct from Codex, the coding assistant building this dashboard.",
  supportedIntents: ["future_handoff"],
  availableTools: [],
  permissions: ["future_kodex_handoff"],
  status: "planned",
  roadmap: ["Send coding prompts/specs to Kodex", "Track Kodex outputs", "Attach outputs to dashboard tasks"]
};
