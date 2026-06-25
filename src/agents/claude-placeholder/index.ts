import type { AgentDefinition } from "../../types";

export const claudePlaceholderAgent: AgentDefinition = {
  id: "claude-agent",
  name: "AI Hub Agent",
  type: "sub-agent",
  description: "Opens Claude, ChatGPT, Copilot and other AI systems, and packages selected context into a copy-ready handoff prompt.",
  supportedIntents: ["ai_handoff", "open_url"],
  availableTools: [
    {
      name: "open_ai_system",
      description: "Open an external AI system in the default browser.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["open_external_url"]
    },
    {
      name: "compose_handoff_prompt",
      description: "Build a copy-ready prompt from the current selection or dashboard context.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: []
    }
  ],
  permissions: ["open_external_url", "external_ai_handoff"],
  status: "active",
  lastActiveAt: new Date().toISOString(),
  roadmap: ["Direct API handoff", "Track AI outputs", "Attach outputs to tasks"]
};
