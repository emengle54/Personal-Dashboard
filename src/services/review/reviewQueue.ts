import type { FileRecord, ReviewQueueItem, ReviewQueueKind, ReviewQueueSummary, SafetySettings } from "../../types";
import { isOldFileCandidate } from "../safety/safetyPolicy";

export function buildReviewQueue(files: FileRecord[], settings: SafetySettings, kind: ReviewQueueKind): ReviewQueueItem[] {
  return files
    .filter((file) => matchesKind(file, settings, kind))
    .map((file) => buildItem(file, kind))
    .sort((a, b) => priorityScore(b.priority) - priorityScore(a.priority) || b.confidence - a.confidence);
}

export function buildReviewSummary(files: FileRecord[], settings: SafetySettings): ReviewQueueSummary {
  return {
    rename: buildReviewQueue(files, settings, "rename").length,
    version: buildReviewQueue(files, settings, "version").length,
    cleanup: buildReviewQueue(files, settings, "cleanup").length,
    crossFunctional: buildReviewQueue(files, settings, "crossFunctional").length,
    aiTagged: buildReviewQueue(files, settings, "aiTagged").length
  };
}

function matchesKind(file: FileRecord, settings: SafetySettings, kind: ReviewQueueKind): boolean {
  if (kind === "rename") return Boolean(file.needsRenameReview);
  if (kind === "version") return Boolean(file.needsVersionReview);
  if (kind === "cleanup") return isOldFileCandidate(file, settings);
  if (kind === "crossFunctional") return Boolean(file.isCrossFunctional);
  return Boolean(file.isAiTagged);
}

function buildItem(file: FileRecord, kind: ReviewQueueKind): ReviewQueueItem {
  const confidence = file.departmentConfidence ?? 0.62;
  if (kind === "rename") {
    return {
      id: `${kind}-${file.id}`,
      kind,
      file,
      title: "Rename review",
      reason: "Filename does not match the dashboard naming standard or contains weak naming signals.",
      proposedValue: file.suggestedRename,
      confidence,
      priority: file.suggestedRename ? "high" : "medium"
    };
  }
  if (kind === "version") {
    return {
      id: `${kind}-${file.id}`,
      kind,
      file,
      title: "Version review",
      reason: "Filename is missing a V01/V02 style version or needs next-version review.",
      proposedValue: file.suggestedNextVersion ?? "V01",
      confidence: 0.72,
      priority: "high"
    };
  }
  if (kind === "cleanup") {
    return {
      id: `${kind}-${file.id}`,
      kind,
      file,
      title: "Cleanup / archive review",
      reason: "File is old enough to review for archive. The app proposes archive first, not delete.",
      proposedValue: "Archive review",
      confidence: 0.64,
      priority: "medium"
    };
  }
  if (kind === "crossFunctional") {
    return {
      id: `${kind}-${file.id}`,
      kind,
      file,
      title: "Cross-functional review",
      reason: "File appears relevant to more than one department or workstream.",
      proposedValue: file.departmentSuggestions.map((suggestion) => suggestion.departmentCode).join(", "),
      confidence,
      priority: "medium"
    };
  }
  return {
    id: `${kind}-${file.id}`,
    kind,
    file,
    title: "AI-tagged review",
    reason: "File is tagged as AI work or has AI-related naming signals.",
    proposedValue: file.detectedDepartment && file.detectedDepartment !== "AI" ? `${file.detectedDepartment} + AI` : "AI",
    confidence,
    priority: "low"
  };
}

function priorityScore(priority: ReviewQueueItem["priority"]): number {
  if (priority === "high") return 3;
  if (priority === "medium") return 2;
  return 1;
}
