import { describe, expect, it } from "vitest";
import { classifyDepartment } from "./classificationService";

describe("classificationService", () => {
  it("keeps AI as both a standalone department signal and cross-functional tag", () => {
    const classification = classifyDepartment({
      filename: "USPV AI AE intake automation workflow.md",
      text: "Agent workflow for adverse event intake in US pharmacovigilance."
    });

    expect(classification.primaryDepartment).toBe("USPV");
    expect(classification.isAiTagged).toBe(true);
    expect(classification.isCrossFunctional).toBe(true);
    expect(classification.tags.some((tag) => tag.tag === "AI")).toBe(true);
  });

  it("distinguishes GlobalPV from USPV when global language is stronger", () => {
    const classification = classifyDepartment({
      filename: "global pharmacovigilance expansion SOP.docx",
      text: "Global safety governance and pharmacovigilance expansion"
    });

    expect(classification.primaryDepartment).toBe("GlobalPV");
  });
});
