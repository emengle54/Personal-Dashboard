import { Inbox, RefreshCw, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import {
  buildOperationsSnapshot,
  labelForBucket,
  type OperationsBucket,
  type OperationsInboxItem
} from "../../services/operations/operationsService";
import type { ClaudeHubResult, DashboardState, FileRecord, ProductivitySnapshot } from "../../types";
import type { ViewKey } from "../layout/Sidebar";
import { bucketTabs, OperationItemRow } from "./operationsUi";

interface UnifiedInboxViewProps {
  state: DashboardState;
  productivity: ProductivitySnapshot;
  onNavigate: (view: ViewKey) => void;
  onSelectFile: (file: FileRecord) => void;
  onOpenEmailMessage: (messageId: string) => void;
  claudeResult?: ClaudeHubResult;
  claudeStatus?: string;
  isClaudeRunning?: boolean;
  canUseClaude?: boolean;
  onRunClaudeTriage: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onSyncOutlook: () => Promise<void>;
  isOutlookSyncing: boolean;
  isDesktopRuntime: boolean;
}

export function UnifiedInboxView({
  state,
  productivity,
  onNavigate,
  onSelectFile,
  onOpenEmailMessage,
  claudeResult,
  claudeStatus,
  isClaudeRunning,
  canUseClaude = false,
  onRunClaudeTriage,
  onRefresh,
  onSyncOutlook,
  isOutlookSyncing,
  isDesktopRuntime
}: UnifiedInboxViewProps) {
  const [activeBucket, setActiveBucket] = useState<OperationsBucket | "all">("all");
  const snapshot = useMemo(() => buildOperationsSnapshot({ state, productivity }), [state, productivity]);
  const items = activeBucket === "all" ? snapshot.inboxItems : snapshot.inboxItems.filter((item) => item.bucket === activeBucket);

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
    <div className="view-stack ops-view unified-inbox">
      <div className="section-title">
        <div>
          <h1>Unified Inbox</h1>
          <p>Email, file review, workspace tasks, approvals, and system alerts in one triage queue.</p>
        </div>
        <div className="button-stack">
          <button className="action-button ghost" type="button" onClick={() => void onRefresh()}>
            <RefreshCw size={16} />
            Refresh
          </button>
          <button
            className="action-button ghost"
            type="button"
            onClick={() => void onRunClaudeTriage()}
            disabled={!canUseClaude || isClaudeRunning || items.length === 0}
            title={canUseClaude ? "Ask Claude to triage this unified inbox" : "Add a valid Anthropic API key in Settings"}
          >
            <Sparkles size={16} />
            {isClaudeRunning ? "Triaging" : "Claude Triage"}
          </button>
          <button className="action-button" type="button" onClick={() => void onSyncOutlook()} disabled={!isDesktopRuntime || isOutlookSyncing}>
            <Inbox size={16} />
            {isOutlookSyncing ? "Syncing" : "Sync Outlook"}
          </button>
        </div>
      </div>

      <section className="inbox-bucket-grid">
        {bucketTabs.map((tab) => {
          const count = tab.key === "all" ? snapshot.inboxItems.length : snapshot.bucketCounts[tab.key];
          return (
            <button type="button" className={activeBucket === tab.key ? "inbox-bucket active" : "inbox-bucket"} key={tab.key} onClick={() => setActiveBucket(tab.key)}>
              {tab.icon}
              <span>{tab.label}</span>
              <strong>{count}</strong>
            </button>
          );
        })}
      </section>

      <section className="panel unified-inbox-panel">
        <div className="panel-header">
          <h2>{activeBucket === "all" ? "All work" : labelForBucket(activeBucket)}</h2>
          <span className="count-pill">{items.length} items</span>
        </div>
        {(claudeStatus || claudeResult) && (
          <div className="ops-claude-panel inline">
            {claudeStatus && <p className={claudeStatus.includes("could not") ? "status-message danger" : "status-message"}>{claudeStatus}</p>}
            {claudeResult && <pre>{claudeResult.text}</pre>}
          </div>
        )}
        <div className="ops-list large">
          {items.map((item) => (
            <OperationItemRow item={item} onActivate={activate} key={item.id} />
          ))}
          {items.length === 0 && <p className="empty-state padded">No items in this bucket.</p>}
        </div>
      </section>
    </div>
  );
}
