import { describe, expect, it } from "vitest";
import type { FileRecord } from "../../types";
import { getVersionFromName, needsVersionReview, suggestNextVersion } from "./versioningService";

const baseFile = (id: number, currentName: string): FileRecord => ({
  id,
  originalName: currentName,
  currentName,
  originalPath: `C:\\Sample\\${currentName}`,
  currentPath: `C:\\Sample\\${currentName}`,
  extension: ".docx",
  fileType: "document",
  size: 10,
  createdAt: "2026-05-22T00:00:00.000Z",
  modifiedAt: "2026-05-22T00:00:00.000Z",
  indexedAt: "2026-05-22T00:00:00.000Z",
  status: "active",
  tags: [],
  departmentSuggestions: []
});

describe("versioningService", () => {
  it("parses V01 style versions", () => {
    expect(getVersionFromName("2026-05-22_USPV_AEIntake_ProcessGuide_V03_Final.docx")).toBe("V03");
    expect(needsVersionReview("AE intake notes.docx")).toBe(true);
  });

  it("suggests the next version when related files exist", () => {
    const target = baseFile(1, "2026-05-22_USPV_AEIntake_ProcessGuide_V02_Draft.docx");
    const suggestion = suggestNextVersion(target, [
      target,
      baseFile(2, "2026-05-21_USPV_AEIntake_ProcessGuide_V01_Draft.docx"),
      baseFile(3, "2026-05-22_USPV_AEIntake_ProcessGuide_V02_Review.docx")
    ]);

    expect(suggestion.version).toBe("V03");
    expect(suggestion.needsReview).toBe(false);
  });
});
