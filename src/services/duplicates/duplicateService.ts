import type { FileRecord } from "../../types";

export interface DuplicateGroup {
  reason: string;
  confidence: number;
  files: FileRecord[];
}

export function detectDuplicateCandidates(files: FileRecord[]): DuplicateGroup[] {
  const byHash = new Map<string, FileRecord[]>();
  for (const file of files) {
    if (!file.contentHash) continue;
    const group = byHash.get(file.contentHash) ?? [];
    group.push(file);
    byHash.set(file.contentHash, group);
  }

  const hashGroups = Array.from(byHash.values())
    .filter((group) => group.length > 1)
    .map((group) => ({ reason: "Files share the same content hash.", confidence: 0.98, files: group }));

  const nameGroups = new Map<string, FileRecord[]>();
  for (const file of files) {
    const key = file.currentName.toLowerCase().replace(/\s*\(\d+\)/g, "").replace(/copy/gi, "").replace(/[^a-z0-9]+/g, "");
    const group = nameGroups.get(key) ?? [];
    group.push(file);
    nameGroups.set(key, group);
  }

  const fuzzyGroups = Array.from(nameGroups.values())
    .filter((group) => group.length > 1)
    .map((group) => ({ reason: "Filenames look nearly identical.", confidence: 0.7, files: group }));

  return [...hashGroups, ...fuzzyGroups];
}
