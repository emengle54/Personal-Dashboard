import type { AppRuntimeInfo, DashboardState, GraphConnectionStatus, OpenAiConnectionStatus, ProductivitySnapshot } from "../../types";
import { isClaudeReady } from "../ai/claudeStatus";

export type HealthLevel = "pass" | "warn" | "fail";

export interface HealthCheck {
  label: string;
  detail: string;
  level: HealthLevel;
  group: "runtime" | "email" | "files" | "safety" | "workspace";
}

export interface HealthCapability {
  label: string;
  value: string;
  detail: string;
  level: HealthLevel;
}

export type HealthActionKind = "refresh" | "sync_outlook" | "connect_graph" | "settings" | "none";

export interface HealthNextAction {
  label: string;
  detail: string;
  level: HealthLevel;
  action: HealthActionKind;
}

export interface HealthDiagnostics {
  checks: HealthCheck[];
  capabilities: HealthCapability[];
  nextActions: HealthNextAction[];
  score: {
    passing: number;
    warnings: number;
    failing: number;
    total: number;
  };
  readiness: {
    label: string;
    detail: string;
    level: HealthLevel;
  };
}

export interface BuildHealthDiagnosticsInput {
  state: DashboardState;
  productivity: ProductivitySnapshot;
  graphStatus?: GraphConnectionStatus;
  openAiStatus?: OpenAiConnectionStatus;
  runtimeInfo?: AppRuntimeInfo;
  isDesktopRuntime: boolean;
  isAutoSyncEnabled: boolean;
}

export function buildHealthDiagnostics(input: BuildHealthDiagnosticsInput): HealthDiagnostics {
  const checks = buildChecks(input);
  const score = {
    passing: checks.filter((check) => check.level === "pass").length,
    warnings: checks.filter((check) => check.level === "warn").length,
    failing: checks.filter((check) => check.level === "fail").length,
    total: checks.length
  };
  const readiness = readinessFromScore(score);
  return {
    checks,
    capabilities: buildCapabilities(input),
    nextActions: buildNextActions(input, checks),
    score,
    readiness
  };
}

function buildChecks({
  state,
  productivity,
  graphStatus,
  openAiStatus,
  runtimeInfo,
  isDesktopRuntime,
  isAutoSyncEnabled
}: BuildHealthDiagnosticsInput): HealthCheck[] {
  const safety = state.safetySettings;
  const safetyGuarded =
    safety.requireConfirmationForAllMutations &&
    safety.backupBeforeMutation &&
    safety.bulkActionsDryRunOnly &&
    safety.deleteDisabled &&
    safety.archiveInsteadOfDelete;
  const graphScopes = graphStatus?.scopes ?? [];
  const hasSendScope = graphScopes.includes("Mail.Send");
  const hasWriteScope = graphScopes.includes("Mail.ReadWrite");
  const reviewBacklog = state.counts.renameReviewFiles + state.counts.versionReviewFiles + state.counts.oldFileReviewFiles;
  const claudeReady = isClaudeReady(openAiStatus);

  return [
    {
      label: "Running as desktop app",
      detail: isDesktopRuntime ? `${runtimeInfo?.runtime ?? "Desktop"} runtime is active.` : "Browser preview cannot run Outlook or filesystem actions.",
      level: isDesktopRuntime ? "pass" : "fail",
      group: "runtime"
    },
    {
      label: "Installed app path",
      detail: runtimeInfo?.runtime === "installed-desktop" ? "Using the stable installed executable." : runtimeInfo?.executablePath ?? "Runtime path unavailable.",
      level: runtimeInfo?.runtime === "installed-desktop" ? "pass" : "warn",
      group: "runtime"
    },
    {
      label: "Microsoft Graph connection",
      detail: graphStatus?.label ?? "Graph status has not loaded.",
      level: graphStatus?.authenticated ? "pass" : "fail",
      group: "email"
    },
    {
      label: "Graph permission scope",
      detail:
        hasSendScope || hasWriteScope
          ? "Send or write scopes are present. Keep explicit confirmation before draft, send, move, archive, or delete actions."
          : "Graph scopes are read-focused.",
      level: hasSendScope || hasWriteScope ? "warn" : "pass",
      group: "email"
    },
    {
      label: "Outlook sync",
      detail: state.emailAgent.lastSyncError ?? state.emailAgent.lastAction ?? "No Outlook sync activity yet.",
      level: state.emailAgent.lastSyncError ? "fail" : state.emailAgent.inbox.length > 0 ? "pass" : "warn",
      group: "email"
    },
    {
      label: "Outlook auto-sync",
      detail: isAutoSyncEnabled ? "Auto-sync is enabled." : "Auto-sync is paused.",
      level: isAutoSyncEnabled ? "pass" : "warn",
      group: "email"
    },
    {
      label: "Claude API",
      detail: openAiStatus?.label ?? "Claude status has not loaded.",
      level: claudeReady ? "pass" : "warn",
      group: "email"
    },
    {
      label: "File index",
      detail: `${state.counts.totalFiles} files indexed across ${state.watchedFolders.length} watched folder${state.watchedFolders.length === 1 ? "" : "s"}.`,
      level: state.counts.totalFiles > 0 ? "pass" : "warn",
      group: "files"
    },
    {
      label: "File watchers",
      detail: state.watchedFolders.length > 0 ? "At least one folder is watched for local changes." : "No watched folders are configured.",
      level: state.watchedFolders.length > 0 ? "pass" : "warn",
      group: "files"
    },
    {
      label: "Review backlog",
      detail: reviewBacklog > 0 ? `${reviewBacklog} file review item${reviewBacklog === 1 ? "" : "s"} need triage.` : "No file review backlog is currently visible.",
      level: reviewBacklog > 0 ? "warn" : "pass",
      group: "files"
    },
    {
      label: "Safety policy",
      detail: safetyGuarded ? "Mutation guardrails are enabled: confirmation, backup, dry-run bulk actions, and archive-first cleanup." : "One or more mutation guardrails are relaxed.",
      level: safetyGuarded ? "pass" : "fail",
      group: "safety"
    },
    {
      label: "Pending confirmations",
      detail:
        state.counts.pendingConfirmations > 0
          ? `${state.counts.pendingConfirmations} action${state.counts.pendingConfirmations === 1 ? "" : "s"} waiting for explicit confirmation.`
          : "No pending mutation confirmations.",
      level: state.counts.pendingConfirmations > 0 ? "warn" : "pass",
      group: "safety"
    },
    {
      label: "Workspace data",
      detail: `${productivity.openTaskCount} open task${productivity.openTaskCount === 1 ? "" : "s"} and ${productivity.notes.length} note${productivity.notes.length === 1 ? "" : "s"}.`,
      level: "pass",
      group: "workspace"
    }
  ];
}

function buildCapabilities({ state, productivity, graphStatus, openAiStatus, isDesktopRuntime }: BuildHealthDiagnosticsInput): HealthCapability[] {
  const nativeLaunch = isDesktopRuntime ? "Native apps + URLs" : "URLs only";
  const graphValue = graphStatus?.authenticated ? "Connected" : "Needs sign-in";
  const claudeReady = isClaudeReady(openAiStatus);
  const claudeApiValue = claudeReady ? openAiStatus?.model ?? "Ready" : "Not ready";
  const safetyValue = state.safetySettings.requireConfirmationForAllMutations && state.safetySettings.deleteDisabled ? "Guarded" : "Review policy";

  return [
    {
      label: "Files",
      value: `${state.counts.totalFiles} indexed`,
      detail: state.watchedFolders.length > 0 ? `${state.watchedFolders.length} watched folder${state.watchedFolders.length === 1 ? "" : "s"}` : "No watched folders",
      level: state.counts.totalFiles > 0 ? "pass" : "warn"
    },
    {
      label: "Outlook",
      value: graphValue,
      detail: state.emailAgent.inbox.length > 0 ? `${state.emailAgent.inbox.length} cached message${state.emailAgent.inbox.length === 1 ? "" : "s"}` : "No mailbox cache loaded",
      level: graphStatus?.authenticated ? "pass" : "fail"
    },
    {
      label: "Claude API",
      value: claudeApiValue,
      detail: openAiStatus?.source === "environment" ? "Loaded from environment" : openAiStatus?.source === "settings" ? "Saved in dashboard settings" : "Add a key in Settings",
      level: claudeReady ? "pass" : "warn"
    },
    {
      label: "Launcher",
      value: nativeLaunch,
      detail: isDesktopRuntime ? "Can launch desktop apps, files, and web targets" : "Browser preview cannot launch local apps",
      level: isDesktopRuntime ? "pass" : "warn"
    },
    {
      label: "Workspace",
      value: `${productivity.openTaskCount} open tasks`,
      detail: `${productivity.notes.length} note${productivity.notes.length === 1 ? "" : "s"} and ${productivity.recentLaunches.length} recent launch${productivity.recentLaunches.length === 1 ? "" : "es"}`,
      level: "pass"
    },
    {
      label: "Safety",
      value: safetyValue,
      detail: state.safetySettings.deleteDisabled ? "Delete disabled by default" : "Delete is enabled",
      level: safetyValue === "Guarded" ? "pass" : "fail"
    }
  ];
}

function buildNextActions(input: BuildHealthDiagnosticsInput, checks: HealthCheck[]): HealthNextAction[] {
  const { state, graphStatus, openAiStatus, runtimeInfo, isDesktopRuntime } = input;
  const actions: HealthNextAction[] = [];
  const reviewBacklog = state.counts.renameReviewFiles + state.counts.versionReviewFiles + state.counts.oldFileReviewFiles;

  if (!isDesktopRuntime) {
    actions.push({
      label: "Open the installed dashboard",
      detail: "The browser preview cannot run filesystem, Outlook, or local app actions.",
      level: "fail",
      action: "none"
    });
  } else if (runtimeInfo?.runtime !== "installed-desktop") {
    actions.push({
      label: "Use the installed app path",
      detail: "The installed executable is the stable daily-use runtime.",
      level: "warn",
      action: "none"
    });
  }

  if (!graphStatus?.authenticated) {
    actions.push({
      label: "Connect Microsoft Graph",
      detail: graphStatus?.label ?? "Graph status is not authenticated.",
      level: "fail",
      action: "connect_graph"
    });
  } else if (state.emailAgent.inbox.length === 0 && !state.emailAgent.lastSyncError) {
    actions.push({
      label: "Sync Outlook",
      detail: "Graph is connected but no mailbox messages are cached in the dashboard.",
      level: "warn",
      action: "sync_outlook"
    });
  }

  if (state.emailAgent.lastSyncError) {
    actions.push({
      label: "Retry Outlook sync",
      detail: state.emailAgent.lastSyncError,
      level: "fail",
      action: "sync_outlook"
    });
  }

  if (!isClaudeReady(openAiStatus)) {
    actions.push({
      label: "Configure Claude API",
      detail: openAiStatus?.label ?? "Claude status has not loaded.",
      level: "warn",
      action: "settings"
    });
  }

  if (state.counts.totalFiles === 0 || state.watchedFolders.length === 0) {
    actions.push({
      label: "Index a working folder",
      detail: "Files become searchable after Settings indexes a local folder from the desktop app.",
      level: "warn",
      action: "settings"
    });
  }

  if (state.counts.pendingConfirmations > 0) {
    actions.push({
      label: "Resolve pending confirmations",
      detail: `${state.counts.pendingConfirmations} guarded action${state.counts.pendingConfirmations === 1 ? "" : "s"} need a yes/no decision.`,
      level: "warn",
      action: "refresh"
    });
  }

  if (reviewBacklog > 0) {
    actions.push({
      label: "Triage file review backlog",
      detail: `${reviewBacklog} rename, version, or old-file review item${reviewBacklog === 1 ? "" : "s"} are visible.`,
      level: "warn",
      action: "refresh"
    });
  }

  if (actions.length === 0 && checks.every((check) => check.level === "pass")) {
    actions.push({
      label: "All core checks are green",
      detail: "Refresh health before major mailbox or file-work sessions.",
      level: "pass",
      action: "refresh"
    });
  }

  return actions.sort((a, b) => levelWeight(b.level) - levelWeight(a.level)).slice(0, 5);
}

function readinessFromScore(score: HealthDiagnostics["score"]): HealthDiagnostics["readiness"] {
  if (score.failing > 0) {
    return {
      label: "Needs attention",
      detail: `${score.failing} failing check${score.failing === 1 ? "" : "s"} block full one-stop-shop operation.`,
      level: "fail"
    };
  }
  if (score.warnings > 0) {
    return {
      label: "Operational with gaps",
      detail: `${score.warnings} warning${score.warnings === 1 ? "" : "s"} remain before the dashboard is fully tuned.`,
      level: "warn"
    };
  }
  return {
    label: "Ready",
    detail: "Core dashboard systems are available for daily work.",
    level: "pass"
  };
}

function levelWeight(level: HealthLevel): number {
  if (level === "fail") return 3;
  if (level === "warn") return 2;
  return 1;
}
