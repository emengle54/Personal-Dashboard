import type { ActivityLogEntry, ConfirmationRequest } from "./activity";
import type { AgentDefinition, AgentOrgNode } from "./agents";
import type { DashboardCounts, Department, FilePreview, FileRecord, SearchResult, SuggestedAction } from "./files";
import type { EmailAgentState } from "./email";
import type { SafetySettings } from "./safety";

export interface DashboardState {
  status: "ready" | "indexing" | "watching" | "paused" | "error";
  lastUpdated: string;
  counts: DashboardCounts;
  recentFiles: FileRecord[];
  activeSearches: SearchResult[];
  suggestedActions: SuggestedAction[];
  renameReviewFiles: FileRecord[];
  versionReviewFiles: FileRecord[];
  crossFunctionalFiles: FileRecord[];
  aiTaggedFiles: FileRecord[];
  agents: AgentDefinition[];
  orgChart: AgentOrgNode;
  activity: ActivityLogEntry[];
  departments: Department[];
  watchedFolders: string[];
  safetySettings: SafetySettings;
  emailAgent: EmailAgentState;
  selectedPreview?: FilePreview;
}

export interface MasterAgentResponse {
  message: string;
  parsedIntent?: string;
  routedAgentId?: string;
  files?: FileRecord[];
  searchResult?: SearchResult;
  agents?: AgentDefinition[];
  orgChart?: AgentOrgNode;
  confirmation?: ConfirmationRequest;
  activity?: ActivityLogEntry[];
}

export interface AppRuntimeInfo {
  appName: string;
  appVersion: string;
  executablePath: string;
  databasePath: string;
  dataDir: string;
  runtime: "desktop-dev" | "installed-desktop" | string;
}
