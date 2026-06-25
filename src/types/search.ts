import type { ActivityLogEntry } from "./activity";
import type { AgentDefinition } from "./agents";
import type { EmailSummary } from "./email";
import type { Department, FileRecord, SuggestedAction } from "./files";

export interface UniversalSearchResult {
  query: string;
  total: number;
  files: FileRecord[];
  actions: SuggestedAction[];
  agents: AgentDefinition[];
  departments: Department[];
  activity: ActivityLogEntry[];
  email: EmailSummary[];
  explanation: string;
}
