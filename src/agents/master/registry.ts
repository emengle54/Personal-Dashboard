import type { AgentDefinition, AgentOrgNode, AgentTool } from "../../types";
import { fileFinderOrganizerAgent } from "../file-finder-organizer/fileAgent";
import { appLauncherPlaceholderAgent } from "../app-launcher-placeholder";
import { browserPlaceholderAgent } from "../browser-placeholder";
import { claudePlaceholderAgent } from "../claude-placeholder";
import { emailPlaceholderAgent } from "../email-placeholder";
import { kodexPlaceholderAgent } from "../kodex-placeholder";
import { taskPlaceholderAgent } from "../task-placeholder";

const masterTools: AgentTool[] = [
  tool("route_task", "Route a parsed command to the best available sub-agent.", ["local_agent_registry"]),
  tool("list_agents", "List active and planned sub-agents.", []),
  tool("register_agent", "Register a new sub-agent placeholder or implementation.", ["agent_registry_write"]),
  tool("update_agent_status", "Update a sub-agent status.", ["agent_registry_write"]),
  tool("show_agent_org_chart", "Return the current agent organizational chart.", []),
  tool("get_dashboard_state", "Load live dashboard state from local database.", ["local_database_read"]),
  tool("log_master_action", "Write a master-agent audit entry.", ["audit_log_write"]),
  tool("request_user_confirmation", "Open a confirmation flow before sensitive actions.", ["user_confirmation"])
];

export const masterAgentDefinition: AgentDefinition = {
  id: "master-agent",
  name: "Master Agent",
  type: "master",
  description: "Central orchestrator for local work, sub-agent routing, department context, AI context, audit logging, and confirmations.",
  supportedIntents: ["route_task", "list_agents", "show_agent_org_chart"],
  availableTools: masterTools,
  permissions: ["local_database_read", "audit_log_write", "user_confirmation"],
  status: "active"
};

export const agentRegistry: AgentDefinition[] = [
  masterAgentDefinition,
  fileFinderOrganizerAgent,
  emailPlaceholderAgent,
  browserPlaceholderAgent,
  claudePlaceholderAgent,
  kodexPlaceholderAgent,
  appLauncherPlaceholderAgent,
  taskPlaceholderAgent
];

export function buildAgentOrgChart(agents: AgentDefinition[] = agentRegistry): AgentOrgNode {
  const master = agents.find((agent) => agent.type === "master") ?? masterAgentDefinition;
  return {
    id: master.id,
    name: master.name,
    status: master.status,
    description: master.description,
    capabilities: master.availableTools.map((toolDef) => toolDef.name),
    children: agents
      .filter((agent) => agent.id !== master.id)
      .map((agent) => ({
        id: agent.id,
        name: agent.name,
        status: agent.status,
        description: agent.description,
        capabilities: agent.supportedIntents
      }))
  };
}

function tool(name: string, description: string, permissionsRequired: string[]): AgentTool {
  return {
    name,
    description,
    inputSchema: {},
    outputSchema: {},
    permissionsRequired
  };
}
