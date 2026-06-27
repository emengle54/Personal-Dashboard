import { describe, expect, it } from "vitest";
import { buildMockDashboardState, mockFiles } from "../../app/mockData";
import { buildHealthDiagnostics } from "./healthService";
import type { DashboardState, GraphConnectionStatus, OpenAiConnectionStatus, ProductivitySnapshot } from "../../types";

const productivity: ProductivitySnapshot = {
  tasks: [],
  notes: [],
  recentLaunches: [],
  openTaskCount: 0
};

const connectedGraph: GraphConnectionStatus = {
  configured: true,
  authenticated: true,
  tenantId: "Lenztx.onmicrosoft.com",
  clientId: "client",
  scopes: ["offline_access", "User.Read", "Mail.Read"],
  profile: {
    displayName: "Ethan",
    email: "ethan@example.com",
    lastVerifiedAt: "2026-06-23T00:00:00Z"
  },
  label: "Microsoft Graph is connected."
};

const openAiConfigured: OpenAiConnectionStatus = {
  configured: true,
  ready: true,
  model: "claude-sonnet-4-6",
  source: "settings",
  label: "Claude API is ready."
};

describe("healthService", () => {
  it("flags browser preview as unable to run desktop actions", () => {
    const diagnostics = buildHealthDiagnostics({
      state: buildMockDashboardState(mockFiles),
      productivity,
      graphStatus: { ...connectedGraph, authenticated: false, label: "Connect from desktop." },
      openAiStatus: { ...openAiConfigured, configured: false, ready: false, source: "missing", label: "Missing key." },
      runtimeInfo: {
        appName: "Master Agent Dashboard",
        appVersion: "browser-preview",
        executablePath: "Browser preview",
        databasePath: "Browser preview",
        dataDir: "Browser preview",
        runtime: "browser-preview"
      },
      isDesktopRuntime: false,
      isAutoSyncEnabled: true
    });

    expect(diagnostics.readiness.level).toBe("fail");
    expect(diagnostics.checks.find((check) => check.label === "Running as desktop app")?.level).toBe("fail");
    expect(diagnostics.nextActions[0].label).toBe("Open the installed dashboard");
  });

  it("passes core checks for an installed app with connected services and safe policy", () => {
    const state = healthyState();
    const diagnostics = buildHealthDiagnostics({
      state,
      productivity,
      graphStatus: connectedGraph,
      openAiStatus: openAiConfigured,
      runtimeInfo: {
        appName: "Master Agent Dashboard",
        appVersion: "0.1.0",
        executablePath: "C:\\App\\MasterAgentDashboard.exe",
        databasePath: "C:\\Data\\dashboard.sqlite",
        dataDir: "C:\\Data",
        runtime: "installed-desktop"
      },
      isDesktopRuntime: true,
      isAutoSyncEnabled: true
    });

    expect(diagnostics.readiness.level).toBe("pass");
    expect(diagnostics.score.failing).toBe(0);
    expect(diagnostics.score.warnings).toBe(0);
    expect(diagnostics.capabilities.find((capability) => capability.label === "Outlook")?.value).toBe("Connected");
  });

  it("warns when Graph has send or write scopes", () => {
    const diagnostics = buildHealthDiagnostics({
      state: healthyState(),
      productivity,
      graphStatus: {
        ...connectedGraph,
        scopes: ["offline_access", "User.Read", "Mail.ReadWrite", "Mail.Send"]
      },
      openAiStatus: openAiConfigured,
      runtimeInfo: {
        appName: "Master Agent Dashboard",
        appVersion: "0.1.0",
        executablePath: "C:\\App\\MasterAgentDashboard.exe",
        databasePath: "C:\\Data\\dashboard.sqlite",
        dataDir: "C:\\Data",
        runtime: "installed-desktop"
      },
      isDesktopRuntime: true,
      isAutoSyncEnabled: true
    });

    const scopeCheck = diagnostics.checks.find((check) => check.label === "Graph permission scope");
    expect(scopeCheck?.level).toBe("warn");
    expect(scopeCheck?.detail).toContain("explicit confirmation");
    expect(diagnostics.readiness.level).toBe("warn");
  });

  it("prioritizes pending confirmations and review backlog as next actions", () => {
    const state = {
      ...healthyState(),
      counts: {
        ...healthyState().counts,
        pendingConfirmations: 2,
        renameReviewFiles: 3,
        versionReviewFiles: 1,
        oldFileReviewFiles: 4
      }
    };
    const diagnostics = buildHealthDiagnostics({
      state,
      productivity,
      graphStatus: connectedGraph,
      openAiStatus: openAiConfigured,
      runtimeInfo: {
        appName: "Master Agent Dashboard",
        appVersion: "0.1.0",
        executablePath: "C:\\App\\MasterAgentDashboard.exe",
        databasePath: "C:\\Data\\dashboard.sqlite",
        dataDir: "C:\\Data",
        runtime: "installed-desktop"
      },
      isDesktopRuntime: true,
      isAutoSyncEnabled: true
    });

    expect(diagnostics.nextActions.map((action) => action.label)).toContain("Resolve pending confirmations");
    expect(diagnostics.nextActions.map((action) => action.label)).toContain("Triage file review backlog");
  });
});

function healthyState(): DashboardState {
  const state = buildMockDashboardState(mockFiles);
  return {
    ...state,
    counts: {
      totalFiles: 1,
      aiTaggedFiles: 0,
      crossFunctionalFiles: 0,
      renameReviewFiles: 0,
      versionReviewFiles: 0,
      duplicateCandidates: 0,
      pendingConfirmations: 0,
      oldFileReviewFiles: 0
    },
    watchedFolders: ["C:\\Work"],
    renameReviewFiles: [],
    versionReviewFiles: [],
    crossFunctionalFiles: [],
    aiTaggedFiles: [],
    suggestedActions: [],
    emailAgent: {
      ...state.emailAgent,
      connectorStatus: "connected",
      connectorProfile: connectedGraph.profile,
      inbox: [
        {
          id: "message-1",
          subject: "Inbox ready",
          from: "A",
          fromEmail: "a@example.com",
          to: ["ethan@example.com"],
          preview: "Ready",
          receivedAt: "2026-06-23T00:00:00Z",
          isRead: false,
          hasAttachments: false,
          categories: []
        }
      ],
      syncedMailboxMessages: 1,
      totalMailboxMessages: 1,
      lastSyncError: undefined,
      lastAction: "Synced 1 message."
    }
  };
}
