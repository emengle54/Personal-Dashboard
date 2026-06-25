export type ConfirmationStatus = "not_required" | "pending" | "confirmed" | "cancelled" | "failed";

export interface ActivityLogEntry {
  id: number;
  timestamp: string;
  requestingAgent: string;
  actingAgent: string;
  userCommand?: string;
  parsedIntent?: string;
  actionType: string;
  targetType?: string;
  targetId?: string | number;
  previousValue?: string;
  proposedValue?: string;
  confirmationStatus: ConfirmationStatus;
  result?: string;
  error?: string;
  department?: string;
  filePath?: string;
}

export interface ConfirmationRequest {
  actionLogId: number;
  prompt: string;
  currentFilename?: string;
  proposedFilename?: string;
  currentPath?: string;
  proposedPath?: string;
  currentDepartment?: string;
  proposedDepartment?: string;
  reason: string;
  confidence: number;
  impactedRelatedFiles: string[];
}
