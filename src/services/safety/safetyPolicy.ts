import type { FileRecord, SafetySettings } from "../../types";

export const DEFAULT_SAFETY_SETTINGS: SafetySettings = {
  safetyMode: "balanced",
  readOnlyIndexing: true,
  requireConfirmationForAllMutations: true,
  backupBeforeMutation: true,
  bulkActionsDryRunOnly: true,
  deleteDisabled: true,
  archiveInsteadOfDelete: true,
  maxFileSizeMb: 100,
  oldFileReviewDays: 180,
  allowedExtensions: [".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".txt", ".md", ".png", ".jpg", ".jpeg", ".gif", ".webp"],
  excludedPathFragments: ["node_modules", ".git", "AppData", "cache", "tmp", "temp", "$RECYCLE.BIN"],
  namingStandardEnforced: true,
  versioningStandardEnforced: true
};

export function isOldFileCandidate(file: FileRecord, settings: SafetySettings = DEFAULT_SAFETY_SETTINGS, now = new Date()): boolean {
  const modified = new Date(file.modifiedAt);
  if (Number.isNaN(modified.getTime())) return false;
  const ageMs = now.getTime() - modified.getTime();
  const thresholdMs = settings.oldFileReviewDays * 24 * 60 * 60 * 1000;
  return ageMs >= thresholdMs && file.status === "active";
}

export function shouldIndexPath(path: string, settings: SafetySettings = DEFAULT_SAFETY_SETTINGS): boolean {
  const lowerPath = path.toLowerCase();
  return !settings.excludedPathFragments.some((fragment) => lowerPath.includes(fragment.toLowerCase()));
}

export function isAllowedExtension(extension: string, settings: SafetySettings = DEFAULT_SAFETY_SETTINGS): boolean {
  return settings.allowedExtensions.includes(extension.toLowerCase());
}

export function mutationRequiresConfirmation(settings: SafetySettings = DEFAULT_SAFETY_SETTINGS): boolean {
  return settings.requireConfirmationForAllMutations || settings.safetyMode !== "review";
}
