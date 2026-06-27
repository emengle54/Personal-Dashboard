import { ArrowRight, CheckCircle2, HeartPulse, Inbox, RefreshCw, Rocket, ShieldCheck, Sparkles, TimerReset } from "lucide-react";
import { useMemo } from "react";
import { buildOperationsSnapshot, type OperationsInboxItem } from "../../services/operations/operationsService";
import type { ClaudeHubResult, DashboardState, FileRecord, ProductivitySnapshot } from "../../types";
import type { ViewKey } from "../layout/Sidebar";
import { BucketPill, OperationItemRow, PriorityPill } from "./operationsUi";

interface TodayCommandCenterProps {
  state: DashboardState;
  productivity: ProductivitySnapshot;
  isDesktopRuntime: boolean;
  isOutlookSyncing: boolean;
  onNavigate: (view: ViewKey) => void;
  onSelectFile: (file: FileRecord) => void;
  onOpenEmailMessage: (messageId: string) => void;
  claudeResult?: ClaudeHubResult;
  claudeStatus?: string;
  isClaudeRunning?: boolean;
  canUseClaude?: boolean;
  onRunClaudeBrief: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onSyncOutlook: () => Promise<void>;
}

export function TodayCommandCenter({
  state,
  productivity,
  isDesktopRuntime,
  isOutlookSyncing,
  onNavigate,
  onSelectFile,
  onOpenEmailMessage,
  claudeResult,
  claudeStatus,
  isClaudeRunning,
  canUseClaude = false,
  onRunClaudeBrief,
  onRefresh,
  onSyncOutlook
}: TodayCommandCenterProps) {
  const snapshot = useMemo(() => buildOperationsSnapshot({ state, productivity }), [state, productivity]);
  const focusItems = snapshot.inboxItems.filter((item) => item.bucket === "risk" || item.bucket === "needs_me").slice(0, 6);
  const quickWins = snapshot.inboxItems.filter((item) => item.bucket === "quick_win").slice(0, 4);

  function activate(item: OperationsInboxItem) {
    if (item.messageId) {
      onOpenEmailMessage(item.messageId);
      return;
    }
    if (item.file) {
      onSelectFile(item.file);
      onNavigate(item.action === "open_sprint" ? "sprint" : "files");
      return;
    }
    if (item.action === "open_workspace") onNavigate("workspace");
    else if (item.action === "open_review") onNavigate("review");
    else if (item.action === "open_sprint") onNavigate("sprint");
    else if (item.action === "open_email") onNavigate("email");
    else if (item.action === "open_health") onNavigate("health");
    else if (item.action === "open_settings") onNavigate("settings");
  }

  return (
    <div className="view-stack ops-view today-command">
      <div className="section-title">
        <div>
          <h1>Today Command Center</h1>
          <p>One operating surface for mail, file review, tasks, safety gates, and dashboard health.</p>
        </div>
        <div className="button-stack">
          <button className="action-button ghost" type="button" onClick={() => void onRefresh()}>
            <RefreshCw size={16} />
            Refresh
          </button>
          <button
            className="action-button ghost"
            type="button"
            onClick={() => void onRunClaudeBrief()}
            disabled={!canUseClaude || isClaudeRunning}
            title={canUseClaude ? "Ask Claude for a daily operating brief" : "Add a valid Anthropic API key in Settings"}
          >
            <Sparkles size={16} />
            {isClaudeRunning ? "Reading" : "Claude Brief"}
          </button>
          <button className="action-button" type="button" onClick={() => void onSyncOutlook()} disabled={!isDesktopRuntime || isOutlookSyncing}>
            <Inbox size={16} />
            {isOutlookSyncing ? "Syncing" : "Sync Outlook"}
          </button>
        </div>
      </div>

      <section className="today-hero">
        <div className="today-focus panel">
          <span>First move</span>
          <strong>{snapshot.primaryFocus?.title ?? "You are clear"}</strong>
          <p>{snapshot.primaryFocus?.detail ?? "No urgent cross-work item is currently visible."}</p>
          <div className="today-focus-meta">
            {snapshot.primaryFocus && <BucketPill bucket={snapshot.primaryFocus.bucket} />}
            {snapshot.primaryFocus && <PriorityPill priority={snapshot.primaryFocus.priority} />}
          </div>
        </div>

        <div className="daily-brief panel">
          <div className="panel-header">
            <h2>Daily Brief</h2>
            <Rocket size={18} />
          </div>
          <div className="brief-list">
            {snapshot.dailyBrief.map((line) => (
              <div className={`brief-line ${line.level}`} key={line.label}>
                <CheckCircle2 size={16} />
                <div>
                  <strong>{line.label}</strong>
                  <span>{line.detail}</span>
                </div>
              </div>
            ))}
          </div>
          {(claudeStatus || claudeResult) && (
            <div className="ops-claude-panel">
              {claudeStatus && <p className={claudeStatus.includes("could not") ? "status-message danger" : "status-message"}>{claudeStatus}</p>}
              {claudeResult && <pre>{claudeResult.text}</pre>}
            </div>
          )}
        </div>
      </section>

      <section className="ops-metric-grid">
        {snapshot.todayMetrics.map((metric) => (
          <button
            type="button"
            className={`ops-metric ${metric.level}`}
            key={metric.label}
            onClick={() => {
              if (metric.label === "Unified Inbox" || metric.label === "Needs Me") onNavigate("inbox");
              else if (metric.label === "Review Sprint") onNavigate("sprint");
              else if (metric.label === "Open Tasks") onNavigate("workspace");
              else onNavigate("files");
            }}
          >
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
            <em>{metric.detail}</em>
          </button>
        ))}
      </section>

      <section className="content-grid two-col">
        <div className="panel">
          <div className="panel-header">
            <h2>Needs Me Now</h2>
            <button className="text-link-button" type="button" onClick={() => onNavigate("inbox")}>
              Unified Inbox <ArrowRight size={14} />
            </button>
          </div>
          <div className="ops-list">
            {focusItems.map((item) => (
              <OperationItemRow item={item} onActivate={activate} key={item.id} />
            ))}
            {focusItems.length === 0 && <p className="empty-state">No urgent items in the current snapshot.</p>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Quick Wins</h2>
            <TimerReset size={18} />
          </div>
          <div className="ops-list">
            {quickWins.map((item) => (
              <OperationItemRow item={item} onActivate={activate} key={item.id} />
            ))}
            {quickWins.length === 0 && <p className="empty-state">No quick wins queued yet.</p>}
          </div>
        </div>
      </section>

      <section className="content-grid two-col">
        <div className="panel">
          <div className="panel-header">
            <h2>Project Signals</h2>
            <Sparkles size={18} />
          </div>
          <div className="project-signal-grid">
            {snapshot.projectSignals.map((project) => (
              <button type="button" className="project-signal" key={project.name} onClick={() => onNavigate(project.reviewItems > 0 ? "sprint" : "files")}>
                <strong>{project.name}</strong>
                <span>{project.files} files</span>
                <em>{project.reviewItems} review items</em>
              </button>
            ))}
            {snapshot.projectSignals.length === 0 && <p className="empty-state">No project signals yet. Index a working folder to start.</p>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>One-Stop Status</h2>
            <HeartPulse size={18} />
          </div>
          <div className="ops-status-grid">
            <StatusLine label="Desktop actions" value={isDesktopRuntime ? "Available" : "Browser preview"} good={isDesktopRuntime} />
            <StatusLine label="Mailbox cache" value={`${state.emailAgent.inbox.length} messages`} good={state.emailAgent.inbox.length > 0} />
            <StatusLine label="File index" value={`${state.counts.totalFiles} files`} good={state.counts.totalFiles > 0} />
            <StatusLine label="Safety gate" value={state.safetySettings.requireConfirmationForAllMutations ? "On" : "Review"} good={state.safetySettings.requireConfirmationForAllMutations} />
          </div>
          <button className="action-button ghost full-width" type="button" onClick={() => onNavigate("health")}>
            <ShieldCheck size={16} />
            Open Full Health Check
          </button>
        </div>
      </section>
    </div>
  );
}

function StatusLine({ label, value, good }: { label: string; value: string; good: boolean }) {
  return (
    <div className={`ops-status-line ${good ? "pass" : "warn"}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
