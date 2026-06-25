export type { ActivityLogEntry, AgentDefinition, Department, FileRecord } from "../../types";

export interface IndexedFolder {
  path: string;
  status: "active" | "paused" | "removed";
  indexedAt: string;
  lastEventAt?: string;
}
