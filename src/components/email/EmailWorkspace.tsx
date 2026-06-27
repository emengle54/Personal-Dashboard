import { Archive, Clipboard, ExternalLink, FilePlus2, FolderInput, Inbox, MailCheck, MailOpen, Paperclip, RefreshCw, Search, Send, Sparkles, Tag, Trash2 } from "lucide-react";
import { useState } from "react";
import { buildOutlookComposeUrl } from "../../services/email/emailAgentService";
import { isClaudeReady } from "../../services/ai/claudeStatus";
import { confirmAction } from "../../app/confirmDialog";
import type { EmailAgentState, EmailComposeResult, EmailDraft, GraphConnectionStatus, OpenAiConnectionStatus, OutlookMessageActionRequest } from "../../types";

interface EmailWorkspaceProps {
  state: EmailAgentState;
  isSyncing: boolean;
  isDesktopRuntime: boolean;
  isAutoSyncEnabled: boolean;
  autoSyncIntervalSeconds: number;
  graphStatus?: GraphConnectionStatus;
  openAiStatus?: OpenAiConnectionStatus;
  onConnectGraph: () => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => void;
  onSyncConnector: () => Promise<void>;
  onLoadMoreMailbox: () => Promise<void>;
  onSelectFolder: (folderId: string) => Promise<void>;
  onSearchMailbox: (query: string) => void;
  onSelectMessage: (messageId: string) => Promise<void>;
  onSummarizeMessage: (messageId: string) => void;
  onAiSummarize: (messageId: string) => void;
  onAiDraftReply: (messageId: string) => void;
  onComposeDraft: (instruction: string) => Promise<EmailComposeResult | undefined>;
  onNewBlankDraft: () => void;
  onOpenUrl: (url: string) => Promise<unknown>;
  onRunMessageAction: (request: OutlookMessageActionRequest) => Promise<void>;
  onUpdateDraft: (updates: Partial<Pick<EmailDraft, "to" | "subject" | "body" | "confirmedByUser">>) => void;
  onUpdateDraftById: (draftId: string, updates: Partial<Pick<EmailDraft, "to" | "subject" | "body" | "confirmedByUser">>) => void;
  onUpdateDraftConfirmation: (draftId: string, confirmedByUser: boolean) => void;
  onCreateOutlookDraft: (draft: EmailDraft) => Promise<void>;
  onSendOutlookDraft: (draft: EmailDraft) => Promise<void>;
  onRecordSent: () => void;
  onSearchSummaries: (query: string) => void;
}

export function EmailWorkspace({
  state,
  isSyncing,
  isDesktopRuntime,
  isAutoSyncEnabled,
  autoSyncIntervalSeconds,
  graphStatus,
  openAiStatus,
  onConnectGraph,
  onToggleAutoSync,
  onSyncConnector,
  onLoadMoreMailbox,
  onSelectFolder,
  onSearchMailbox,
  onSelectMessage,
  onSummarizeMessage,
  onAiSummarize,
  onAiDraftReply,
  onComposeDraft,
  onNewBlankDraft,
  onOpenUrl,
  onRunMessageAction,
  onUpdateDraft,
  onUpdateDraftById,
  onUpdateDraftConfirmation,
  onCreateOutlookDraft,
  onSendOutlookDraft,
  onRecordSent,
  onSearchSummaries
}: EmailWorkspaceProps) {
  const [categoryInput, setCategoryInput] = useState("");
  const [moveTargetId, setMoveTargetId] = useState("");
  const [composePrompt, setComposePrompt] = useState("");
  const [composeStatus, setComposeStatus] = useState<string>();
  const [isComposing, setIsComposing] = useState(false);
  const testDraft = state.drafts.find((candidate) => candidate.id === "test-email-draft") ?? state.drafts[0];
  const replyDrafts = state.drafts.filter((draft) => draft.kind === "reply");
  const selectedMessage = state.inbox.find((message) => message.id === state.selectedMessageId) ?? state.mailboxSearchResults[0];
  const selectedSummary = selectedMessage ? state.summaries.find((summary) => summary.messageId === selectedMessage.id) : undefined;
  const selectedReplyDraft = selectedMessage ? replyDrafts.find((draft) => draft.sourceMessageId === selectedMessage.id) : undefined;
  const isFallbackReply = selectedReplyDraft?.body.includes("[Local fallback draft");
  const canRecord = testDraft?.status === "ready_to_send" || testDraft?.status === "draft_saved";
  const moveFolders = state.folders.filter((folder) => folder.id !== state.selectedFolderId);
  const graphLabel = graphStatus?.label ?? "Graph status has not been checked yet.";
  const openAiLabel = openAiStatus?.label ?? "Claude API status has not been checked yet.";
  const canUseClaude = isClaudeReady(openAiStatus);
  const canUseEmailAi = isDesktopRuntime;
  const emailAiFallbackCopy = isDesktopRuntime
    ? " Claude is not ready, so these email buttons will create local fallback summaries and drafts until Settings has a valid Anthropic key."
    : " Open the installed desktop app to run Claude or local fallback email actions.";
  const emailAiTitle = canUseClaude
    ? "Use Claude inside the dashboard"
    : isDesktopRuntime
      ? "Claude is not ready; create a local fallback in the dashboard"
      : "Email AI actions run in the installed desktop app";
  const selectedSummaryLabel =
    selectedSummary?.source === "local_fallback"
      ? "Local Fallback Summary"
      : selectedSummary?.source === "openai"
        ? "Legacy OpenAI Summary"
        : "Claude Summary";
  const selectedAiStatus = selectedMessage && state.selectedMessageId === selectedMessage.id ? state.lastAction : undefined;
  const isAiSummarizing = selectedAiStatus?.startsWith("Generating complete AI summary");
  const isAiDrafting = selectedAiStatus?.startsWith("Generating AI reply");
  const isAiWorking = Boolean(isAiSummarizing || isAiDrafting);
  const isAiError = Boolean(
    selectedAiStatus?.includes("failed") ||
      selectedAiStatus?.includes("Unable") ||
      selectedAiStatus?.includes("too low") ||
      selectedAiStatus?.includes("Claude was unavailable")
  );
  const composeActionMessage = state.lastAction && (
    state.lastAction.includes("Outlook") ||
    state.lastAction.includes("Graph") ||
    state.lastAction.includes("recipient email") ||
    state.lastAction.includes("email address") ||
    state.lastAction.includes("valid email") ||
    state.lastAction.includes("Confirm the draft") ||
    state.lastAction.includes("Saved") ||
    state.lastAction.includes("Sent")
  )
    ? state.lastAction
    : undefined;
  const isComposeActionError = Boolean(
    composeActionMessage?.includes("Unable") ||
      composeActionMessage?.includes("needs an email address") ||
      composeActionMessage?.includes("Enter a recipient") ||
      composeActionMessage?.includes("valid email") ||
      composeActionMessage?.includes("Confirm the draft")
  );

  async function copyDraft(draft?: EmailDraft) {
    if (!draft) return;
    const text = [`To: ${draft.to}`, `Subject: ${draft.subject}`, "", draft.body].join("\n");
    await navigator.clipboard.writeText(text);
  }

  async function runCompose() {
    const instruction = composePrompt.trim();
    if (!instruction) return;
    setIsComposing(true);
    setComposeStatus(canUseClaude ? "Asking Claude to write your email..." : "Claude is not ready; creating a local fallback draft...");
    try {
      const result = await onComposeDraft(instruction);
      if (result) {
        setComposeStatus(
          result.source === "local_fallback"
            ? "Claude was unavailable — created a local draft below. Review and rewrite before sending."
            : "Claude wrote the draft below. Review it, add a recipient, then confirm to send."
        );
      } else {
        setComposeStatus("Could not compose the email. Check the Claude status above.");
      }
    } finally {
      setIsComposing(false);
    }
  }

  async function runSelectedMessageAction(request: Omit<OutlookMessageActionRequest, "messageId">) {
    if (!selectedMessage) return;
    if (request.action === "open" && selectedMessage.webLink) {
      await onOpenUrl(selectedMessage.webLink);
      return;
    }
    const needsConfirm = request.action === "delete" || request.action === "archive" || request.action === "move";
    const confirmed = needsConfirm ? await confirmAction(confirmText(request.action, selectedMessage.subject), "Outlook action") : true;
    if (!confirmed) return;
    await onRunMessageAction({ ...request, messageId: selectedMessage.id, confirmed });
  }

  async function sendDraft(draft?: EmailDraft) {
    if (!draft) return;
    const confirmed = await confirmAction(`Send "${draft.subject}" to ${draft.to} through Outlook now?`, "Send email");
    if (!confirmed) return;
    await onSendOutlookDraft(draft);
  }

  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Email Agent</h1>
          <p>{connectorStatusCopy(state)}</p>
        </div>
        <div className="button-stack">
          <button
            type="button"
            className={graphStatus?.authenticated ? "action-button" : "action-button ghost"}
            onClick={() => void onConnectGraph()}
            disabled={graphStatus?.authenticated}
            title={isDesktopRuntime ? "Connect the dashboard to Microsoft Graph mail" : "Graph connection is available in the desktop app"}
          >
            <MailCheck size={16} />
            {graphStatus?.authenticated ? "Graph Connected" : isDesktopRuntime ? "Connect Graph" : "Desktop Graph Login"}
          </button>
          <label className="inline-toggle">
            <input
              type="checkbox"
              checked={isDesktopRuntime && isAutoSyncEnabled}
              disabled={!isDesktopRuntime}
              onChange={(event) => onToggleAutoSync(event.target.checked)}
            />
            {isDesktopRuntime ? `Auto Sync ${autoSyncIntervalSeconds}s` : "Desktop Sync Only"}
          </label>
          <button type="button" className="action-button ghost" onClick={() => void onSyncConnector()} disabled={isSyncing}>
            <RefreshCw size={16} />
            {isSyncing ? "Syncing" : "Sync Outlook"}
          </button>
          <a className="action-button ghost" href={state.outlookUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={16} />
            Outlook
          </a>
        </div>
      </div>

      <div className="email-status-strip">
        <span className={`status-pill ${graphStatus?.authenticated ? "connected" : state.status}`}>
          {graphStatus?.authenticated ? "graph connected" : state.connectorStatus.replace("_", " ")}
        </span>
        <strong>{state.connectorProfile?.displayName ?? "Outlook profile not loaded"}</strong>
        <span>{state.connectorProfile?.email ?? graphStatus?.profile?.email ?? "Sync the connector to load the mailbox profile."}</span>
        <em>{mailboxStatusText(state)}</em>
      </div>
      {graphStatus && (
        <p className={graphStatus.lastError ? "status-message danger" : "status-message"}>
          {graphStatus.label}
          {graphStatus.authenticated ? ` Tenant: ${graphStatus.tenantId}.` : " Sign in once, then sync will use Microsoft Graph first."}
          {graphStatus.lastError ? ` Last Graph error: ${graphStatus.lastError}` : ""}
        </p>
      )}
      <p className={canUseClaude ? "status-message" : "status-message danger"}>
        {openAiLabel}
        {canUseClaude ? ` Model: ${openAiStatus?.model}.` : emailAiFallbackCopy}
      </p>
      {state.lastSyncError && <p className="status-message danger">Outlook sync needs attention: {state.lastSyncError}</p>}

      <div className="content-grid two-col">
        <section className="panel email-agent-panel">
          <div className="panel-header">
            <h2>Outlook Inbox</h2>
            <span className="count-pill">{state.mailboxSearchResults.length} shown</span>
          </div>
          <div className="mailbox-toolbar">
            <label>
              Folder
              <select value={state.selectedFolderId ?? ""} onChange={(event) => void onSelectFolder(event.target.value)} disabled={isSyncing || state.folders.length === 0}>
                {state.folders.length === 0 && <option value="">Inbox</option>}
                {state.folders.map((folder) => (
                  <option value={folder.id} key={folder.id}>
                    {folder.path} ({folder.unreadCount}/{folder.totalCount})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="search-bar embedded-search">
            <Search size={17} />
            <input value={state.mailboxSearchQuery} placeholder="Search synced Outlook messages" onChange={(event) => onSearchMailbox(event.target.value)} />
          </div>
          <div className="action-list email-message-list">
            {state.mailboxSearchResults.map((message) => (
              <button
                type="button"
                className={`email-message-row ${message.isRead ? "read" : "unread"} ${message.id === selectedMessage?.id ? "selected" : ""}`.trim()}
                key={message.id}
                onClick={() => void onSelectMessage(message.id)}
              >
                <strong>{message.subject}</strong>
                <span>{message.preview}</span>
                <em>
                  {message.from} - {formatDateTime(message.receivedAt)}
                </em>
                <small className="message-flags">
                  {message.isRead ? "Read" : "Unread"}
                  {message.hasAttachments ? " - Attachments" : ""}
                  {message.categories.length > 0 ? ` - ${message.categories.join(", ")}` : ""}
                </small>
              </button>
            ))}
            {state.mailboxSearchResults.length === 0 && <p className="empty-state">Sync Outlook or change the search query.</p>}
          </div>
          <div className="mailbox-footer">
            <span>
              {state.syncedMailboxMessages ?? state.inbox.length} synced
              {state.totalMailboxMessages ? ` of ${state.totalMailboxMessages}` : ""}
            </span>
            <button type="button" className="action-button ghost" onClick={() => void onLoadMoreMailbox()} disabled={isSyncing || !state.canLoadMoreMailbox}>
              <RefreshCw size={16} />
              Load More
            </button>
          </div>
        </section>

        <section className="panel email-agent-panel">
          <div className="panel-header">
            <h2>Message Actions</h2>
            <span className="status-pill">{selectedMessage ? "selected" : "idle"}</span>
          </div>
          {selectedMessage ? (
            <div className="selected-email">
              <div className="email-read-header">
                <strong className="email-read-subject">{selectedMessage.subject || "(no subject)"}</strong>
                <div className="email-read-meta">
                  <span><b>From:</b> {selectedMessage.from} {selectedMessage.fromEmail ? `<${selectedMessage.fromEmail}>` : ""}</span>
                  {selectedMessage.to && selectedMessage.to.length > 0 && (
                    <span><b>To:</b> {selectedMessage.to.join("; ")}</span>
                  )}
                  <span><b>Received:</b> {formatDateTime(selectedMessage.receivedAt)}</span>
                  {selectedMessage.hasAttachments && (
                    <span className="email-read-attach"><Paperclip size={13} /> {selectedMessage.attachments?.length ?? "Attachments"}</span>
                  )}
                </div>
              </div>
              <div className="email-read-body">
                {selectedMessage.body && selectedMessage.body.trim()
                  ? selectedMessage.body
                  : selectedMessage.preview && selectedMessage.preview !== "Open this message to load the full Outlook body."
                    ? selectedMessage.preview
                    : "Loading the full message from Outlook…"}
              </div>
              <div className="button-stack">
                <button
                  type="button"
                  className="action-button ai"
                  onClick={() => void onAiSummarize(selectedMessage.id)}
                  disabled={!canUseEmailAi || isAiWorking}
                  title={emailAiTitle}
                >
                  <Sparkles size={16} />
                  {isAiSummarizing ? "Summarizing" : "AI Summary"}
                </button>
                <button
                  type="button"
                  className="action-button ai"
                  onClick={() => void onAiDraftReply(selectedMessage.id)}
                  disabled={!canUseEmailAi || isAiWorking}
                  title={emailAiTitle}
                >
                  <Send size={16} />
                  {isAiDrafting ? "Drafting" : "AI Reply"}
                </button>
                <button type="button" className="action-button ghost" onClick={() => void runSelectedMessageAction({ action: selectedMessage.isRead ? "mark_unread" : "mark_read" })}>
                  <MailOpen size={16} />
                  {selectedMessage.isRead ? "Mark Unread" : "Mark Read"}
                </button>
                <button type="button" className="action-button ghost" onClick={() => void runSelectedMessageAction({ action: "archive" })}>
                  <Archive size={16} />
                  Archive
                </button>
                <button type="button" className="action-button ghost danger-text" onClick={() => void runSelectedMessageAction({ action: "delete" })}>
                  <Trash2 size={16} />
                  Delete
                </button>
                <button type="button" className="action-button ghost" onClick={() => void runSelectedMessageAction({ action: "open" })}>
                  <ExternalLink size={16} />
                  Open
                </button>
              </div>
              {selectedAiStatus && (
                <div className={`message-ai-status ${isAiError ? "danger" : ""}`} role="status" aria-live="polite">
                  <Sparkles size={15} />
                  <span>{selectedAiStatus}</span>
                </div>
              )}

              {selectedSummary && (
                <div className="message-body-preview ai-result-card">
                  <strong>{selectedSummaryLabel}</strong>
                  <pre className="plain-email-summary">{selectedSummary.summary}</pre>
                </div>
              )}

              {selectedReplyDraft && (
                <div className="reply-draft inline-reply-draft">
                  <strong>{isFallbackReply ? "Local Fallback Reply Draft" : "Claude Reply Draft"}</strong>
                  <span>{selectedReplyDraft.to}</span>
                  <textarea
                    value={selectedReplyDraft.body}
                    onChange={(event) => onUpdateDraftById(selectedReplyDraft.id, { body: event.target.value })}
                    rows={5}
                    aria-label="Inline AI reply draft"
                  />
                  <label className="toggle-row">
                    <input
                      type="checkbox"
                      checked={selectedReplyDraft.confirmedByUser}
                      onChange={(event) => onUpdateDraftConfirmation(selectedReplyDraft.id, event.target.checked)}
                    />
                    I confirm this reply can be created in Outlook.
                  </label>
                  <div className="button-stack">
                    <button type="button" className="action-button ghost" onClick={() => copyDraft(selectedReplyDraft)}>
                      <Clipboard size={16} />
                      Copy
                    </button>
                    <button type="button" className="action-button" onClick={() => void onCreateOutlookDraft(selectedReplyDraft)} disabled={selectedReplyDraft.status !== "ready_to_send"}>
                      <MailCheck size={16} />
                      Save Draft
                    </button>
                    <button type="button" className="action-button danger" onClick={() => void sendDraft(selectedReplyDraft)} disabled={selectedReplyDraft.status !== "ready_to_send"}>
                      <Send size={16} />
                      Send Now
                    </button>
                  </div>
                </div>
              )}

              <div className="message-control-grid">
                <label>
                  Move to
                  <select value={moveTargetId} onChange={(event) => setMoveTargetId(event.target.value)}>
                    <option value="">Choose folder</option>
                    {moveFolders.map((folder) => (
                      <option value={folder.id} key={folder.id}>
                        {folder.path}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="action-button ghost" disabled={!moveTargetId} onClick={() => void runSelectedMessageAction({ action: "move", targetFolderId: moveTargetId })}>
                  <FolderInput size={16} />
                  Move
                </button>
                <label>
                  Category
                  <input value={categoryInput} placeholder="Category name" onChange={(event) => setCategoryInput(event.target.value)} />
                </label>
                <button
                  type="button"
                  className="action-button ghost"
                  disabled={!categoryInput.trim()}
                  onClick={() => void runSelectedMessageAction({ action: "add_category", category: categoryInput.trim() })}
                >
                  <Tag size={16} />
                  Add
                </button>
                <button type="button" className="action-button ghost" onClick={() => void runSelectedMessageAction({ action: "clear_categories" })}>
                  <Tag size={16} />
                  Clear
                </button>
              </div>

              {selectedMessage.attachments && selectedMessage.attachments.length > 0 && (
                <div className="attachment-list">
                  <strong>
                    <Paperclip size={16} />
                    Attachments
                  </strong>
                  {selectedMessage.attachments.map((attachment) => (
                    <span key={attachment.id}>
                      {attachment.name} - {formatSize(attachment.size)}
                    </span>
                  ))}
                </div>
              )}

              {selectedMessage.body && (
                <div className="message-body-preview">
                  <strong>Message</strong>
                  <pre>{selectedMessage.body}</pre>
                </div>
              )}
            </div>
          ) : (
            <p className="empty-state">Select a connector message to summarize, extract actions, or draft a reply.</p>
          )}

          <div className="email-task-list">
            <div className="panel-header compact">
              <h2>Extracted Actions</h2>
              <span className="count-pill">{state.tasks.length}</span>
            </div>
            {state.tasks.map((task) => (
              <div className="search-info-row" key={task.id}>
                <strong>{task.task}</strong>
                <span>
                  {task.owner} - {task.due}
                </span>
                <em>{task.priority}</em>
              </div>
            ))}
            {state.tasks.length === 0 && <p className="empty-state">Summaries will add action items here when a message implies follow-up.</p>}
          </div>
        </section>
      </div>

      <div className="content-grid two-col">
        <section className="panel email-agent-panel">
          <div className="panel-header">
            <h2>Compose New Email</h2>
            <span className={`status-pill ${testDraft?.status ?? "draft"}`}>{testDraft?.status ?? "draft"}</span>
          </div>
          <div className="settings-form">
            <label>
              Describe the email for Claude
              <textarea
                value={composePrompt}
                placeholder="e.g. Tell Jordan I'll send the Q3 reconciliation numbers by Thursday and ask for the latest template."
                onChange={(event) => setComposePrompt(event.target.value)}
                rows={3}
              />
            </label>
          </div>
          <div className="button-stack">
            <button
              type="button"
              className="action-button ghost"
              onClick={() => {
                onNewBlankDraft();
                setComposePrompt("");
                setComposeStatus(undefined);
              }}
            >
              <FilePlus2 size={16} />
              New Draft
            </button>
            <button
              type="button"
              className="action-button ai"
              onClick={() => void runCompose()}
              disabled={!canUseEmailAi || isComposing || !composePrompt.trim()}
              title={emailAiTitle}
            >
              <Sparkles size={16} />
              {isComposing ? "Composing" : "AI Compose"}
            </button>
          </div>
          {composeStatus && (
            <p className={`status-message${composeStatus.includes("unavailable") || composeStatus.includes("Could not") ? " danger" : ""}`}>
              {composeStatus}
            </p>
          )}
          <div className="settings-form">
            <label>
              Recipient
              <input value={testDraft?.to ?? ""} placeholder="name@example.com" onChange={(event) => onUpdateDraft({ to: event.target.value })} />
            </label>
            <label>
              Subject
              <input value={testDraft?.subject ?? "Test"} onChange={(event) => onUpdateDraft({ subject: event.target.value })} />
            </label>
            <label>
              Body
              <textarea value={testDraft?.body ?? "Test"} onChange={(event) => onUpdateDraft({ body: event.target.value })} />
            </label>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={testDraft?.confirmedByUser ?? false}
                onChange={(event) => onUpdateDraft({ confirmedByUser: event.target.checked })}
              />
              I confirm this draft can be created in Outlook.
            </label>
          </div>
          <div className="button-stack">
            <button type="button" className="action-button ghost" onClick={() => copyDraft(testDraft)} disabled={!testDraft}>
              <Clipboard size={16} />
              Copy
            </button>
            <button type="button" className="action-button" onClick={() => testDraft && void onCreateOutlookDraft(testDraft)} disabled={!testDraft || testDraft.status !== "ready_to_send"}>
              <MailCheck size={16} />
              Save Draft
            </button>
            <button type="button" className="action-button danger" onClick={() => void sendDraft(testDraft)} disabled={!testDraft || testDraft.status !== "ready_to_send"}>
              <Send size={16} />
              Send Now
            </button>
            <a className="action-button" href={buildOutlookComposeUrl(testDraft)} target="_blank" rel="noreferrer">
              <Send size={16} />
              Web Compose
            </a>
            <button type="button" className="action-button ghost" onClick={onRecordSent} disabled={!canRecord}>
              <MailCheck size={16} />
              Record Sent
            </button>
          </div>
          <p className="status-message">
            {canRecord ? "Ready to save as an Outlook draft. Record sent only after the email is actually sent." : "Recipient plus confirmation are required before Outlook draft creation."}
          </p>
          {composeActionMessage && (
            <p className={`status-message${isComposeActionError ? " danger" : ""}`}>{composeActionMessage}</p>
          )}

          {replyDrafts.map((draft) => (
            <div className="reply-draft" key={draft.id}>
              <strong>{draft.subject}</strong>
              <span>{draft.to}</span>
              <p>{draft.body}</p>
              <label className="toggle-row">
                <input type="checkbox" checked={draft.confirmedByUser} onChange={(event) => onUpdateDraftConfirmation(draft.id, event.target.checked)} />
                I confirm this reply can be created in Outlook.
              </label>
              <div className="button-stack">
                <button type="button" className="action-button ghost" onClick={() => copyDraft(draft)}>
                  <Clipboard size={16} />
                  Copy
                </button>
                <button type="button" className="action-button" onClick={() => void onCreateOutlookDraft(draft)} disabled={draft.status !== "ready_to_send"}>
                  <MailCheck size={16} />
                  Save Draft
                </button>
                <button type="button" className="action-button danger" onClick={() => void sendDraft(draft)} disabled={draft.status !== "ready_to_send"}>
                  <Send size={16} />
                  Send Now
                </button>
                <a className="action-button ghost" href={buildOutlookComposeUrl(draft)} target="_blank" rel="noreferrer">
                  <Send size={16} />
                  Web Reply
                </a>
              </div>
            </div>
          ))}
        </section>

        <section className="panel email-agent-panel">
          <div className="panel-header">
            <h2>Dashboard Email Search</h2>
            <span className="count-pill">{state.searchResults.length} summaries</span>
          </div>
          <div className="search-bar embedded-search">
            <Search size={17} />
            <input value={state.searchQuery} placeholder="Search summaries recorded on dashboard" onChange={(event) => onSearchSummaries(event.target.value)} />
          </div>
          <div className="action-list email-summary-list">
            {state.searchResults.map((summary) => (
              <div className="search-info-row" key={summary.id}>
                <strong>{summary.subject}</strong>
                <span>{summary.summary}</span>
                <em>{summary.participants.join(", ") || summary.source}</em>
              </div>
            ))}
            {state.searchResults.length === 0 && <p className="empty-state">Summarize a connector message or record a sent draft to make it searchable here.</p>}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-header">
          <h2>Email Agent Activity</h2>
          <span className="status-pill">{state.mode.replace("_", " ")}</span>
        </div>
        <div className="activity-row email-activity-row">
          <Inbox size={18} />
          <strong>Email Agent</strong>
          <span>{state.lastAction ?? "Ready."}</span>
          <em>{graphStatus?.configured ? "Graph + Outlook desktop fallback" : "Outlook desktop fallback"}</em>
          <span>No silent send</span>
          <small>
            {graphLabel} {openAiLabel} Reads, summaries, and drafts stay in the dashboard; sending still requires Outlook confirmation.
          </small>
        </div>
      </section>
    </div>
  );
}

function connectorStatusCopy(state: EmailAgentState): string {
  if (state.connectorStatus === "connected") {
    return "Outlook connector mode is active for inbox search, summaries, action extraction, and draft preparation.";
  }
  if (state.connectorStatus === "needs_auth") return "Outlook needs authentication before connector mailbox actions can run.";
  if (state.connectorStatus === "unavailable") return "Outlook connector is unavailable, so Outlook Web handoff remains available.";
  return "Sync Outlook to verify the connector and load mailbox context.";
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function mailboxStatusText(state: EmailAgentState): string {
  const verified = state.connectorProfile ? `Verified ${formatDateTime(state.connectorProfile.lastVerifiedAt)}` : "Not verified in this app session";
  const source =
    state.syncSource === "outlook_desktop"
      ? "Outlook desktop"
      : state.syncSource === "browser_demo"
        ? "browser demo"
        : state.syncSource === "graph"
          ? "Microsoft Graph"
          : "connector";
  if (state.totalMailboxMessages) {
    return `${verified} - ${state.syncedMailboxMessages ?? state.inbox.length}/${state.totalMailboxMessages} from ${source}`;
  }
  return verified;
}

function confirmText(action: OutlookMessageActionRequest["action"], subject: string): string {
  if (action === "delete") return `Delete "${subject}" in Outlook? This moves the message out of the current mailbox view.`;
  if (action === "archive") return `Archive "${subject}" in Outlook? This moves the message to the Outlook Archive folder.`;
  if (action === "move") return `Move "${subject}" to the selected Outlook folder?`;
  return "Apply this Outlook action?";
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
