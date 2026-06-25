import type { ConfirmationRequest } from "../../types";

export function buildRenameConfirmationPrompt(request: ConfirmationRequest): string {
  return [
    "Confirm file rename",
    `Current: ${request.currentFilename ?? "Unknown"}`,
    `Proposed: ${request.proposedFilename ?? "Unknown"}`,
    `Reason: ${request.reason}`,
    `Confidence: ${Math.round(request.confidence * 100)}%`
  ].join("\n");
}
