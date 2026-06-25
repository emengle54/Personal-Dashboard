import type { AgentDefinition } from "../../types";

export const appLauncherPlaceholderAgent: AgentDefinition = {
  id: "local-app-launcher-agent",
  name: "Launcher Agent",
  type: "sub-agent",
  description: "Launches local apps, opens URLs, and runs web searches from one place. Every launch is recorded in the audit log.",
  supportedIntents: ["launch_app", "open_url", "web_search"],
  availableTools: [
    {
      name: "launch_target",
      description: "Open a local app, URL, file, or program+argument pair through the Windows shell.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["local_app_launch"]
    }
  ],
  permissions: ["local_app_launch", "open_external_url"],
  status: "active",
  lastActiveAt: new Date().toISOString(),
  roadmap: ["Pin favorites", "Search installed apps", "Open recent files in their app"]
};
