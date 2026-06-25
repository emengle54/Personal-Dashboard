import { describe, expect, it } from "vitest";
import { buildStructuredFilename, isStructuredFilename, needsRenameReview } from "./namingService";

describe("namingService", () => {
  it("builds names using the required local convention", () => {
    const suggestion = buildStructuredFilename({
      originalName: "AE intake process guide final.docx",
      modifiedAt: "2026-05-22T10:00:00.000Z",
      department: "USPV",
      workstream: "AEIntake",
      project: "ProcessImprovement",
      documentType: "ProcessGuide",
      version: "2",
      status: "Final"
    });

    expect(suggestion.proposedName).toBe("2026-05-22_USPV_AEIntake_ProcessImprovement_ProcessGuide_V02_Final.docx");
  });

  it("detects well-structured and poorly named files", () => {
    expect(isStructuredFilename("2026-05-22_USMedicalAffairs_VIZZ_MSLTraining_Deck_V01_Draft.pptx")).toBe(true);
    expect(needsRenameReview("untitled final final copy.docx")).toBe(true);
  });
});
