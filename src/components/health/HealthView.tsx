import { Activity, AlertTriangle, CheckCircle2, Database, FolderSync, MailCheck, RefreshCw, Settings, XCircle } from "lucide-react";
import { buildHealthDiagnostics, type HealthActionKind, type HealthLevel } from "../../services/health/healthService";
import { isClaudeReady } from "../../services/ai/claudeStatus";
import type { AppRuntimeInfo, DashboardState, GraphConnectionStatus, OpenAiConnectionStatus, ProductivitySnapshot } from "../../types";

interface HealthViewProps {
  state: DashboardState;
  productivity: ProductivitySnapshot;
  graphStatus?: GraphConnectionStatus;
  openAiStatus?: OpenAiConnectionStatus;
  runtimeInfo?: AppRuntimeInfo;
  isDesktopRuntime: boolean;
  isOutlookSyncing: boolean;
  isAutoSyncEnabled: boolean;
  onRefresh: () => Promise<void>;
  onSyncOutlook: () => Promise<void>;
  onConnectGraph: () => Promise<void>;
  onNavigateSettings: () => void;
}

export function HealthView({
  state,
  productivity,
  graphStatus,
  openAiStatus,
  runtimeInfo,
  isDesktopRuntime,
  isOutlookSyncing,
  isAutoSyncEnabled,
  onRefresh,
  onSyncOutlook,
  onConnectGraph,
  onNavigateSettings
}: HealthViewProps) {
  const diagnostics = buildHealthDiagnostics({
    state,
    productivity,
    graphStatus,
    openAiStatus,
    runtimeInfo,
    isDesktopRuntime,
    isAutoSyncEnabled
  });
  const claudeReady = isClaudeReady(openAiStatus);

  return (
    <div className="view-stack health-view">
      <div className="section-title">
        <div>
          <h1>Dashboard Health</h1>
          <p>Connection, runtime, and workflow diagnostics for the daily-use dashboard.</p>
        </div>
        <div className="button-stack">
          <button className="action-button ghost" type="button" onClick={() => void onRefresh()}>
            <RefreshCw size={16} />
            Refresh
          </button>
          <button className="action-button" type="button" onClick={() => void onSyncOutlook()} disabled={isOutlookSyncing || !isDesktopRuntime}>
            <FolderSync size={16} />
            {isOutlookSyncing ? "Syncing" : "Sync Outlook"}
          </button>
        </div>
      </div>

      <section className="health-score-grid">
        <ScoreCard label="Passing" value={diagnostics.score.passing} level="pass" />
        <ScoreCard label="Warnings" value={diagnostics.score.warnings} level="warn" />
        <ScoreCard label="Failing" value={diagnostics.score.failing} level="fail" />
      </section>

      <section className="health-command-grid">
        <div className={`panel health-readiness-card ${diagnostics.readiness.level}`}>
          <span>System readiness</span>
          <strong>{diagnostics.readiness.label}</strong>
          <p>{diagnostics.readiness.detail}</p>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Next Actions</h2>
            <AlertTriangle size={18} />
          </div>
          <div className="health-next-list">
            {diagnostics.nextActions.map((action) => (
              <div className={`health-next-action ${action.level}`} key={`${action.label}-${action.action}`}>
                <div>
                  <strong>{action.label}</strong>
                  <span>{action.detail}</span>
                </div>
                {action.action !== "none" && (
                  <button className="action-button ghost" type="button" onClick={() => runHealthAction(action.action, onRefresh, onSyncOutlook, onConnectGraph, onNavigateSettings)} disabled={isOutlookSyncing && action.action === "sync_outlook"}>
                    {healthActionLabel(action.action, isOutlookSyncing)}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="health-capability-grid">
        {diagnostics.capabilities.map((capability) => (
          <div className={`health-capability ${capability.level}`} key={capability.label}>
            <span>{capability.label}</span>
            <strong>{capability.value}</strong>
            <em>{capability.detail}</em>
          </div>
        ))}
      </section>

      <section className="health-grid">
        <div className="panel">
          <div className="panel-header">
            <h2>Runtime</h2>
            <Activity size={18} />
          </div>
          <div className="health-detail-list">
            <Detail label="Runtime" value={runtimeInfo?.runtime ?? "Unknown"} />
            <Detail label="Version" value={runtimeInfo?.appVersion ?? "Unknown"} />
            <Detail label="Executable" value={runtimeInfo?.executablePath ?? "Unknown"} />
            <Detail label="Database" value={runtimeInfo?.databasePath ?? "Unknown"} />
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Outlook</h2>
            <MailCheck size={18} />
          </div>
          <div className="health-detail-list">
            <Detail label="Graph" value={graphStatus?.label ?? "Not checked"} />
            <Detail label="Profile" value={state.emailAgent.connectorProfile?.email ?? graphStatus?.profile?.email ?? "Not loaded"} />
            <Detail label="Folder" value={selectedFolderName(state)} />
            <Detail label="Messages" value={`${state.emailAgent.syncedMailboxMessages ?? state.emailAgent.inbox.length} / ${state.emailAgent.totalMailboxMessages ?? 0}`} />
            <Detail label="Auto-sync" value={isAutoSyncEnabled ? "Enabled, 30 seconds" : "Paused"} />
            {state.emailAgent.lastSyncError && <Detail label="Last error" value={state.emailAgent.lastSyncError} danger />}
          </div>
          <div className="button-stack">
            <button className="action-button ghost" type="button" onClick={() => void onConnectGraph()} disabled={graphStatus?.authenticated}>
              <MailCheck size={16} />
              {graphStatus?.authenticated ? "Graph Connected" : "Connect Graph"}
            </button>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>AI + Files</h2>
            <Database size={18} />
          </div>
          <div className="health-detail-list">
            <Detail label="Claude API" value={openAiStatus?.label ?? "Not checked"} danger={!claudeReady} />
            <Detail label="Indexed files" value={String(state.counts.totalFiles)} />
            <Detail label="Watched folders" value={String(state.watchedFolders.length)} />
            <Detail label="Open tasks" value={String(productivity.openTaskCount)} />
          </div>
          <button className="action-button ghost" type="button" onClick={onNavigateSettings}>
            <Settings size={16} />
            Open Settings
          </button>
        </div>

        <div className="panel health-check-panel">
          <div className="panel-header">
            <h2>Checks</h2>
            <CheckCircle2 size={18} />
          </div>
          <div className="health-check-list">
            {diagnostics.checks.map((check) => (
              <div className={`health-check ${check.level}`} key={check.label}>
                <HealthIcon level={check.level} />
                <div>
                  <strong>{check.label}</strong>
                  <span>{check.detail}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function selectedFolderName(state: DashboardState): string {
  const selected = state.emailAgent.folders.find((folder) => folder.id === state.emailAgent.selectedFolderId);
  return selected ? `${selected.path} (${selected.unreadCount}/${selected.totalCount})` : "Inbox";
}

function ScoreCard({ label, value, level }: { label: string; value: number; level: HealthLevel }) {
  return (
    <div className={`health-score-card ${level}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Detail({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className={danger ? "health-detail danger" : "health-detail"}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function HealthIcon({ level }: { level: HealthLevel }) {
  if (level === "pass") return <CheckCircle2 size={18} />;
  if (level === "fail") return <XCircle size={18} />;
  return <AlertTriangle size={18} />;
}

function runHealthAction(
  action: HealthActionKind,
  onRefresh: () => Promise<void>,
  onSyncOutlook: () => Promise<void>,
  onConnectGraph: () => Promise<void>,
  onNavigateSettings: () => void
) {
  if (action === "refresh") void onRefresh();
  if (action === "sync_outlook") void onSyncOutlook();
  if (action === "connect_graph") void onConnectGraph();
  if (action === "settings") onNavigateSettings();
}

function healthActionLabel(action: HealthActionKind, isOutlookSyncing: boolean): string {
  if (action === "refresh") return "Refresh";
  if (action === "sync_outlook") return isOutlookSyncing ? "Syncing" : "Sync";
  if (action === "connect_graph") return "Connect";
  if (action === "settings") return "Settings";
  return "";
}
