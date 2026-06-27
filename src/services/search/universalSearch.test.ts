import { describe, expect, it } from "vitest";
import { buildMockDashboardState, mockFiles } from "../../app/mockData";
import { universalSearch } from "./universalSearch";

describe("universalSearch", () => {
  it("finds files and actions", () => {
    const state = buildMockDashboardState(mockFiles);
    const result = universalSearch(state, "VIZZ");
    expect(result.total).toBeGreaterThan(0);
    expect(result.files.some((file) => file.currentPath.toLowerCase().includes("vizz"))).toBe(true);
  });

  it("finds agents by capability", () => {
    const state = buildMockDashboardState();
    const result = universalSearch(state, "rename");
    expect(result.agents.some((agent) => agent.id === "file-finder-organizer-agent")).toBe(true);
  });
});
