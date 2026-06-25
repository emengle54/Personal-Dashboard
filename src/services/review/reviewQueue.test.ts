import { describe, expect, it } from "vitest";
import { buildMockDashboardState } from "../../app/mockData";
import { buildReviewQueue, buildReviewSummary } from "./reviewQueue";

describe("reviewQueue", () => {
  it("builds rename and version queues from indexed files", () => {
    const state = buildMockDashboardState();
    const summary = buildReviewSummary(state.recentFiles, state.safetySettings);

    expect(summary.rename).toBeGreaterThan(0);
    expect(summary.version).toBeGreaterThan(0);
  });

  it("includes proposed rename values where available", () => {
    const state = buildMockDashboardState();
    const queue = buildReviewQueue(state.recentFiles, state.safetySettings, "rename");

    expect(queue.some((item) => item.proposedValue)).toBe(true);
  });
});
