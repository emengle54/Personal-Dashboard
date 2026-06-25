import { describe, expect, it } from "vitest";
import type { FileRecord } from "../../types";
import { DEFAULT_SAFETY_SETTINGS, isAllowedExtension, isOldFileCandidate, shouldIndexPath } from "./safetyPolicy";

const file = (modifiedAt: string): FileRecord => ({
  id: 1,
  originalName: "old.docx",
  currentName: "old.docx",
  originalPath: "C:\\Sample\\old.docx",
  currentPath: "C:\\Sample\\old.docx",
  extension: ".docx",
  fileType: "document",
  size: 10,
  createdAt: modifiedAt,
  modifiedAt,
  indexedAt: modifiedAt,
  status: "active",
  tags: [],
  departmentSuggestions: []
});

describe("safetyPolicy", () => {
  it("flags old active files for review without deleting them", () => {
    expect(isOldFileCandidate(file("2025-01-01T00:00:00.000Z"), DEFAULT_SAFETY_SETTINGS, new Date("2026-05-22T00:00:00.000Z"))).toBe(true);
  });

  it("excludes known noisy paths and limits extensions", () => {
    expect(shouldIndexPath("C:\\Project\\node_modules\\package.json")).toBe(false);
    expect(isAllowedExtension(".docx")).toBe(true);
    expect(isAllowedExtension(".exe")).toBe(false);
  });
});
