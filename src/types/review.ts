import type { FileRecord } from "./files";

export type ReviewQueueKind = "rename" | "version" | "cleanup" | "crossFunctional" | "aiTagged";

export interface ReviewQueueItem {
  id: string;
  kind: ReviewQueueKind;
  file: FileRecord;
  title: string;
  reason: string;
  proposedValue?: string;
  confidence: number;
  priority: "high" | "medium" | "low";
}

export interface ReviewQueueSummary {
  rename: number;
  version: number;
  cleanup: number;
  crossFunctional: number;
  aiTagged: number;
}
