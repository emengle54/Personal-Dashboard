import { describe, expect, it } from "vitest";
import { buildMockDashboardState, mockFiles } from "../../app/mockData";
import type { EmailMailboxMessage, ProductivitySnapshot } from "../../types";
import { buildOperationsSnapshot } from "./operationsService";

const emptyProductivity: ProductivitySnapshot = {
  tasks: [],
  notes: [],
  recentLaunches: [],
  openTaskCount: 0
};

describe("operationsService", () => {
  it("puts pending confirmations at the top of the cross-work queue", () => {
    const state = buildMockDashboardState(mockFiles);
    const snapshot = buildOperationsSnapshot({
      state: {
        ...state,
        counts: { ...state.counts, pendingConfirmations: 1 },
        activity: [
          {
            id: 99,
            timestamp: "2026-06-23T13:00:00Z",
            requestingAgent: "Master Agent",
            actingAgent: "file-finder-organizer-agent",
            actionType: "rename_file",
            confirmationStatus: "pending",
            proposedValue: "2026-06-23_GlobalPV_AEIntake_ProcessGuide_V01_Final.docx"
          },
          ...state.activity
        ]
      },
      productivity: emptyProductivity,
      now: new Date("2026-06-23T14:00:00Z")
    });

    expect(snapshot.primaryFocus?.source).toBe("confirmation");
    expect(snapshot.primaryFocus?.priority).toBe("critical");
    expect(snapshot.bucketCounts.needs_me).toBeGreaterThan(0);
  });

  it("classifies actionable mail separately from newsletter noise", () => {
    const state = buildMockDashboardState(mockFiles);
    const messages: EmailMailboxMessage[] = [
      {
        id: "please-review",
        subject: "Please review launch plan by Friday",
        from: "Avery",
        fromEmail: "avery@example.com",
        to: ["ethan@example.com"],
        preview: "Please approve the updated plan before the deadline.",
        receivedAt: "2026-06-23T12:00:00Z",
        isRead: false,
        hasAttachments: true,
        categories: [],
        importance: "high"
      },
      {
        id: "newsletter",
        subject: "Weekly regulatory newsletter",
        from: "Newsletter",
        fromEmail: "news@example.com",
        to: ["ethan@example.com"],
        preview: "A weekly digest and unsubscribe footer.",
        receivedAt: "2026-06-23T11:00:00Z",
        isRead: false,
        hasAttachments: false,
        categories: ["newsletter"]
      }
    ];

    const snapshot = buildOperationsSnapshot({
      state: {
        ...state,
        emailAgent: {
          ...state.emailAgent,
          connectorStatus: "connected",
          inbox: messages
        }
      },
      productivity: emptyProductivity,
      now: new Date("2026-06-23T14:00:00Z")
    });

    expect(snapshot.inboxItems.find((item) => item.id === "email-please-review")?.bucket).toBe("risk");
    expect(snapshot.inboxItems.find((item) => item.id === "email-newsletter")?.bucket).toBe("fyi");
  });

  it("turns due tasks into needs-me and overdue tasks into risk", () => {
    const state = buildMockDashboardState([]);
    const snapshot = buildOperationsSnapshot({
      state,
      productivity: {
        ...emptyProductivity,
        openTaskCount: 2,
        tasks: [
          {
            id: 1,
            title: "Finish daily brief",
            status: "open",
            priority: "normal",
            dueDate: "2026-06-23",
            source: "test",
            createdAt: "2026-06-22T10:00:00Z",
            updatedAt: "2026-06-23T10:00:00Z"
          },
          {
            id: 2,
            title: "Past-due follow-up",
            status: "open",
            priority: "high",
            dueDate: "2026-06-21",
            source: "test",
            createdAt: "2026-06-20T10:00:00Z",
            updatedAt: "2026-06-22T10:00:00Z"
          }
        ]
      },
      now: new Date("2026-06-23T14:00:00Z")
    });

    expect(snapshot.inboxItems.find((item) => item.id === "task-1")?.bucket).toBe("needs_me");
    expect(snapshot.inboxItems.find((item) => item.id === "task-2")?.bucket).toBe("risk");
  });

  it("builds review sprint items and project signals from indexed files", () => {
    const state = buildMockDashboardState(mockFiles);
    const snapshot = buildOperationsSnapshot({
      state,
      productivity: emptyProductivity,
      now: new Date("2026-06-23T14:00:00Z")
    });

    expect(snapshot.reviewTotal).toBeGreaterThan(0);
    expect(snapshot.sprintItems.some((item) => item.kind === "rename")).toBe(true);
    expect(snapshot.projectSignals.map((project) => project.name)).toContain("VIZZ PI");
  });
});
