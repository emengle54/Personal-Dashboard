export type AgentStatus = "active" | "idle" | "paused" | "planned" | "error";

export type AgentIntent =
  | "route_task"
  | "list_agents"
  | "show_agent_org_chart"
  | "index_folder"
  | "watch_folder"
  | "search_files"
  | "preview_file"
  | "classify_file_department"
  | "suggest_file_tags"
  | "suggest_file_name"
  | "suggest_next_version"
  | "detect_duplicates"
  | "detect_cross_functional_files"
  | "propose_rename"
  | "execute_rename_after_confirmation"
  | "get_file_history"
  | "log_action"
  | "search_email"
  | "draft_email"
  | "record_email_summary"
  | "launch_app"
  | "open_url"
  | "web_search"
  | "add_task"
  | "add_note"
  | "ai_handoff"
  | "future_handoff";

export interface AgentTool<Input = unknown, Output = unknown> {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  permissionsRequired: string[];
  handler?: (input: Input) => Promise<Output> | Output;
}

export interface AgentDefinition {
  id: string;
  name: string;
  type: "master" | "sub-agent" | "placeholder";
  description: string;
  supportedIntents: AgentIntent[];
  availableTools: AgentTool[];
  permissions: string[];
  status: AgentStatus;
  lastActiveAt?: string;
  roadmap?: string[];
}

export interface ParsedTask {
  rawCommand: string;
  intent: AgentIntent;
  assignedAgentId: string;
  confidence: number;
  entities: Record<string, string | number | boolean | string[]>;
  requiresConfirmation: boolean;
}

export interface AgentTaskRecord {
  id: number | string;
  requestingAgentId: string;
  assignedAgentId: string;
  userCommand: string;
  parsedIntent: ParsedTask;
  status: "queued" | "running" | "completed" | "failed" | "awaiting_confirmation";
  result?: string;
  createdAt: string;
  completedAt?: string;
}

export interface AgentOrgNode {
  id: string;
  name: string;
  status: AgentStatus;
  description: string;
  capabilities: string[];
  children?: AgentOrgNode[];
}
