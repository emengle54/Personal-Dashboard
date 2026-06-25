import type { FileRecord } from "../../types";

export interface VersionSuggestion {
  version: string;
  reason: string;
  confidence: number;
  relatedFiles: FileRecord[];
  needsReview: boolean;
}

export function getVersionFromName(filename: string): string | undefined {
  const match = filename.match(/(?:^|[_\-\s])V(\d{1,2})(?:[_\-\s.]|$)/i);
  if (!match) return undefined;
  return `V${match[1].padStart(2, "0")}`;
}

export function needsVersionReview(filename: string): boolean {
  return !getVersionFromName(filename);
}

export function suggestNextVersion(file: FileRecord, allFiles: FileRecord[]): VersionSuggestion {
  const relatedFiles = findRelatedVersionFiles(file, allFiles);
  const versions = relatedFiles
    .map((related) => getVersionFromName(related.currentName))
    .filter((version): version is string => Boolean(version))
    .map((version) => Number(version.slice(1)));

  const currentVersion = getVersionFromName(file.currentName);
  if (versions.length === 0 && currentVersion) {
    return {
      version: currentVersion,
      reason: "The current filename already includes a version and no higher related version was detected.",
      confidence: 0.78,
      relatedFiles,
      needsReview: false
    };
  }

  const next = versions.length > 0 ? Math.max(...versions) + 1 : 1;
  return {
    version: `V${String(next).padStart(2, "0")}`,
    reason: relatedFiles.length
      ? "Similar filenames were found, so the next available version was suggested."
      : "No similar versioned files were found, so V01 is suggested for review.",
    confidence: relatedFiles.length ? 0.82 : 0.58,
    relatedFiles,
    needsReview: relatedFiles.length === 0
  };
}

export function findRelatedVersionFiles(file: FileRecord, allFiles: FileRecord[]): FileRecord[] {
  const normalized = normalizeVersionStem(file.currentName);
  return allFiles.filter((candidate) => candidate.id !== file.id && normalizeVersionStem(candidate.currentName) === normalized);
}

function normalizeVersionStem(filename: string): string {
  return filename
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/(?:^|[_\-\s])v\d{1,2}(?:$|[_\-\s])/gi, "_")
    .replace(/(?:draft|review|final|archived)/gi, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}
