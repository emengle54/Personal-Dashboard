import type { DepartmentCode, DocumentStatus } from "./files";

export interface SafetySettings {
  safetyMode: "balanced" | "strict" | "review";
  readOnlyIndexing: boolean;
  requireConfirmationForAllMutations: boolean;
  backupBeforeMutation: boolean;
  backupFolder?: string;
  bulkActionsDryRunOnly: boolean;
  deleteDisabled: boolean;
  archiveInsteadOfDelete: boolean;
  maxFileSizeMb: number;
  oldFileReviewDays: number;
  allowedExtensions: string[];
  excludedPathFragments: string[];
  namingStandardEnforced: boolean;
  versioningStandardEnforced: boolean;
}

export interface StandardFileDraft {
  folderPath?: string;
  date: string;
  department: DepartmentCode;
  workstream: string;
  project: string;
  documentType: string;
  version: string;
  status: DocumentStatus;
  extension: string;
  templateKind: "blank" | "notes" | "memo" | "tracker";
}

export interface StandardFileProposal {
  filename: string;
  fullPath?: string;
  draft: StandardFileDraft;
  reason: string;
  confidence: number;
}
