export type DepartmentCode = "USMedicalAffairs" | "USPV" | "GlobalPV" | "AI";
export type FileStatus = "active" | "missing" | "archived" | "deleted";
export type DocumentStatus = "Draft" | "Review" | "Final" | "Archived";

export interface Department {
  id: number | string;
  name: string;
  code: DepartmentCode;
  description: string;
  fileCount?: number;
  aiTaggedCount?: number;
}

export interface FileTag {
  tag: string;
  tagType: "department" | "workstream" | "cross-functional" | "ai" | "status" | "system";
  confidence: number;
  confirmedByUser: boolean;
}

export interface FileDepartmentSuggestion {
  departmentCode: DepartmentCode;
  relationshipType: "primary" | "secondary";
  confidence: number;
  confirmedByUser: boolean;
}

export interface FileRecord {
  id: number;
  originalName: string;
  currentName: string;
  originalPath: string;
  currentPath: string;
  extension: string;
  fileType: string;
  size: number;
  createdAt: string;
  modifiedAt: string;
  indexedAt: string;
  contentHash?: string;
  status: FileStatus;
  detectedDepartment?: DepartmentCode;
  departmentConfidence?: number;
  tags: FileTag[];
  departmentSuggestions: FileDepartmentSuggestion[];
  suggestedRename?: string;
  suggestedNextVersion?: string;
  needsRenameReview?: boolean;
  needsVersionReview?: boolean;
  isCrossFunctional?: boolean;
  isAiTagged?: boolean;
}

export interface FilePreview {
  file: FileRecord;
  previewKind: "text" | "markdown" | "csv" | "office-text" | "pdf-metadata" | "image-metadata" | "metadata";
  previewText?: string;
  metadata: Record<string, string | number | boolean | null>;
  extractionStatus: "complete" | "partial" | "metadata_only" | "failed" | "pending";
  extractionError?: string;
}

export interface RenameProposal {
  fileId: number;
  currentFilename: string;
  proposedFilename: string;
  currentPath: string;
  proposedPath: string;
  currentDepartment?: DepartmentCode;
  proposedDepartment?: DepartmentCode;
  reason: string;
  confidence: number;
  impactedRelatedFiles: FileRecord[];
}

export interface SearchResult {
  files: FileRecord[];
  total: number;
  query: string;
  explanation: string;
}

export interface DashboardCounts {
  totalFiles: number;
  aiTaggedFiles: number;
  crossFunctionalFiles: number;
  renameReviewFiles: number;
  versionReviewFiles: number;
  duplicateCandidates: number;
  pendingConfirmations: number;
  oldFileReviewFiles: number;
}

export interface SuggestedAction {
  id: string | number;
  title: string;
  description: string;
  actionType: "rename" | "version" | "department" | "duplicate" | "cross_functional" | "indexing" | "archive" | "cleanup" | "standard_name";
  confidence: number;
  fileId?: number;
}
