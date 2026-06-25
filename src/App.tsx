import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityLog } from "./components/activity/ActivityLog";
import { AgentOrgChart } from "./components/agents/AgentOrgChart";
import { ConfirmationModal } from "./components/confirmation/ConfirmationModal";
import { DepartmentCards } from "./components/departments/DepartmentCards";
import { EmailWorkspace } from "./components/email/EmailWorkspace";
import { FileExplorer } from "./components/files/FileExplorer";
import { HealthView } from "./components/health/HealthView";
import { TodayCommandCenter } from "./components/operations/TodayCommandCenter";
import { UnifiedInboxView } from "./components/operations/UnifiedInboxView";
import { ReviewSprintView } from "./components/operations/ReviewSprintView";
import { PreviewPanel } from "./components/files/PreviewPanel";
import { Sidebar, type ViewKey } from "./components/layout/Sidebar";
import { ReviewQueue } from "./components/review/ReviewQueue";
import { UniversalSearchResults } from "./components/search/UniversalSearchResults";
import { TopBar } from "./components/layout/TopBar";
import { SettingsPanel } from "./components/settings/SettingsPanel";
import {
  getDashboardState,
  getAppRuntimeInfo,
  getGraphConnectionStatus,
  getOpenAiConnectionStatus,
  initializeDashboard,
  composeEmailAi,
  createOutlookDraft,
  fetchOutlookMessageDetails,
  generateEmailAi,
  isRunningInTauri,
  openIndexedFile,
  previewFile,
  proposeArchive,
  proposeRename,
  proposeStandardFile,
  revealIndexedFile,
  runOutlookMessageAction,
  resolveConfirmation,
  runMasterCommand,
  searchFiles,
  selectAndIndexFolder,
  sendOutlookDraft,
  saveOpenAiApiKey,
  startGraphAuth,
  syncOutlookMailboxPage,
  updateSafetySettings
} from "./app/tauriClient";
import { buildMockDashboardState } from "./app/mockData";
import {
  applyOutlookMessageAction,
  applyOutlookMessageDetails,
  markDraftSaved,
  markDraftSent,
  markOutlookSyncFailed,
  recordSentTestEmail,
  searchEmailSummaries,
  searchOutlookMailbox,
  selectOutlookMessage,
  summarizeOutlookMessage,
  syncOutlookConnector,
  updateDraft,
  updateDraftConfirmation,
  upsertTestDraft
} from "./services/email/emailAgentService";
import { LauncherView } from "./components/launcher/LauncherView";
import { AiHubView } from "./components/ai/AiHubView";
import { AiWorkView } from "./components/ai/AiWorkView";
import { WorkspaceView } from "./components/workspace/WorkspaceView";
import { CommandPalette } from "./components/command/CommandPalette";
import { masterAgent } from "./agents/master/masterAgent";
import {
  getProductivitySnapshot,
  createTask,
  setTaskStatus as setTaskStatusClient,
  deleteTask as deleteTaskClient,
  createNote as createNoteClient,
  updateNote as updateNoteClient,
  deleteNote as deleteNoteClient,
  launchTarget as launchTargetClient,
  launchUrl as launchUrlClient,
  launchRaw
} from "./app/commandCenterClient";
import { findLaunchTarget, buildSearchUrl, normalizeUrl } from "./services/launcher/launchCatalog";
import { universalSearch } from "./services/search/universalSearch";
import type {
  ConfirmationRequest,
  AppRuntimeInfo,
  DashboardState,
  EmailAiResult,
  FilePreview,
  FileRecord,
  MasterAgentResponse,
  OpenAiConnectionStatus,
  SafetySettings,
  SearchResult,
  StandardFileDraft,
  UniversalSearchResult
} from "./types";
import type { EmailComposeResult, EmailDraft, EmailMailboxMessage } from "./types";
import type { EmailAgentState, GraphConnectionStatus, OutlookMailboxSyncResult } from "./types";
import type { OutlookMessageActionRequest } from "./types";
import type { LaunchTarget, NewTaskInput, NoteItem, ProductivitySnapshot, TaskStatus } from "./types";
import "./styles.css";
import "./commandCenter.css";

const OUTLOOK_PAGE_SIZE = 100;
const OUTLOOK_INITIAL_SYNC_MAX_MESSAGES = 100;
const OUTLOOK_AUTO_SYNC_MAX_MESSAGES = 100;
const OUTLOOK_AUTO_SYNC_MS = 30_000;
const EMAIL_CACHE_KEY = "master-agent-dashboard.emailAgent.v2";

export function App() {
  const [state, setState] = useState<DashboardState>(() => {
    const initial = buildMockDashboardState([]);
    return { ...initial, emailAgent: loadCachedEmailAgent() ?? initial.emailAgent };
  });
  const [activeView, setActiveView] = useState<ViewKey>("home");
  const [selectedFile, setSelectedFile] = useState<FileRecord | undefined>();
  const [selectedPreview, setSelectedPreview] = useState<FilePreview | undefined>();
  const [searchResult, setSearchResult] = useState<SearchResult | undefined>();
  const [universalSearchResult, setUniversalSearchResult] = useState<UniversalSearchResult | undefined>();
  const [masterResponse, setMasterResponse] = useState<MasterAgentResponse | undefined>();
  const [pendingConfirmation, setPendingConfirmation] = useState<ConfirmationRequest | undefined>();
  const [settingsMessage, setSettingsMessage] = useState<string | undefined>();
  const [runtimeInfo, setRuntimeInfo] = useState<AppRuntimeInfo | undefined>();
  const [outlookSyncing, setOutlookSyncing] = useState(false);
  const [outlookAutoSync, setOutlookAutoSync] = useState(true);
  const [graphStatus, setGraphStatus] = useState<GraphConnectionStatus | undefined>();
  const [openAiStatus, setOpenAiStatus] = useState<OpenAiConnectionStatus | undefined>();
  const outlookSyncingRef = useRef(false);
  const stateRef = useRef(state);
  const desktopRuntime = isRunningInTauri();
  const [productivity, setProductivity] = useState<ProductivitySnapshot>({
    tasks: [],
    notes: [],
    recentLaunches: [],
    openTaskCount: 0
  });
  const [paletteOpen, setPaletteOpen] = useState(false);

  const refreshProductivity = useCallback(async () => {
    try {
      setProductivity(await getProductivitySnapshot());
    } catch {
      // non-fatal: productivity is a secondary surface
    }
  }, []);

  const refreshGraphStatus = useCallback(async () => {
    try {
      setGraphStatus(await getGraphConnectionStatus());
    } catch (error) {
      setGraphStatus({
        configured: true,
        authenticated: false,
        tenantId: "Lenztx.onmicrosoft.com",
        clientId: "c5d64e4b-6ba4-4485-89de-bbf9cda43eb8",
        scopes: ["offline_access", "User.Read", "Mail.ReadWrite", "Mail.Send"],
        label: describeError(error, "Microsoft Graph status could not be loaded.")
      });
    }
  }, []);

  const refreshOpenAiStatus = useCallback(async () => {
    try {
      setOpenAiStatus(await getOpenAiConnectionStatus());
    } catch (error) {
      setOpenAiStatus({
        configured: false,
        model: "claude-sonnet-4-6",
        source: "missing",
        label: describeError(error, "Claude email AI status could not be loaded.")
      });
    }
  }, []);

  const refreshRuntimeInfo = useCallback(async () => {
    try {
      setRuntimeInfo(await getAppRuntimeInfo());
    } catch {
      setRuntimeInfo(undefined);
    }
  }, []);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    void refreshProductivity();
  }, [refreshProductivity]);

  useEffect(() => {
    void refreshGraphStatus();
  }, [refreshGraphStatus]);

  useEffect(() => {
    void refreshOpenAiStatus();
  }, [refreshOpenAiStatus]);

  useEffect(() => {
    void refreshRuntimeInfo();
  }, [refreshRuntimeInfo]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const refresh = useCallback(async () => {
    const nextState = await getDashboardState();
    setState((current) => ({ ...nextState, emailAgent: current.emailAgent }));
    void refreshGraphStatus();
    void refreshOpenAiStatus();
    void refreshRuntimeInfo();
    void refreshProductivity();
  }, [refreshGraphStatus, refreshOpenAiStatus, refreshProductivity, refreshRuntimeInfo]);

  useEffect(() => {
    let mounted = true;
    void initializeDashboard().then((initialState) => {
      if (mounted) {
        setState((current) => ({
          ...initialState,
          emailAgent: mergeCachedEmailAgent(initialState.emailAgent, loadCachedEmailAgent() ?? current.emailAgent)
        }));
      }
    });
    const timer = window.setInterval(() => void refresh(), 7000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [refresh]);

  useEffect(() => {
    persistEmailAgent(state.emailAgent);
  }, [state.emailAgent]);

  useEffect(() => {
    if (!selectedFile) {
      setSelectedPreview(undefined);
      return;
    }
    let mounted = true;
    void previewFile(selectedFile.id).then((preview) => {
      if (mounted) setSelectedPreview(preview);
    });
    return () => {
      mounted = false;
    };
  }, [selectedFile]);

  useEffect(() => {
    if (!selectedFile) return;
    const nextSelected = findFileInState(state, selectedFile.id);
    if (!nextSelected) {
      setSelectedFile(undefined);
      return;
    }
    if (
      nextSelected.currentPath !== selectedFile.currentPath ||
      nextSelected.currentName !== selectedFile.currentName ||
      nextSelected.status !== selectedFile.status ||
      nextSelected.indexedAt !== selectedFile.indexedAt
    ) {
      setSelectedFile(nextSelected);
    }
  }, [selectedFile, state]);

  useEffect(() => {
    if (!isRunningInTauri() || activeView !== "email" || !outlookAutoSync) return;
    const startupTimer = window.setTimeout(() => {
      if (!outlookSyncingRef.current && state.emailAgent.connectorStatus !== "connected") {
        void handleAutoSyncOutlookConnector();
      }
    }, 800);
    const intervalTimer = window.setInterval(() => {
      if (!outlookSyncingRef.current && state.emailAgent.connectorStatus === "connected") {
        void handleAutoSyncOutlookConnector();
      }
    }, OUTLOOK_AUTO_SYNC_MS);
    return () => {
      window.clearTimeout(startupTimer);
      window.clearInterval(intervalTimer);
    };
  }, [activeView, outlookAutoSync, state.emailAgent.connectorStatus, state.emailAgent.inbox.length, state.emailAgent.selectedFolderId]);

  async function handleLaunchTarget(target: LaunchTarget) {
    const result = await launchTargetClient(target);
    setMasterResponse({ message: result.message, routedAgentId: "local-app-launcher-agent" });
    void refreshProductivity();
    return result;
  }

  async function handleOpenUrl(url: string) {
    const result = await launchUrlClient(url, url);
    setMasterResponse({ message: result.message, routedAgentId: "local-app-launcher-agent" });
    void refreshProductivity();
    return result;
  }

  async function handleConnectGraph() {
    if (!desktopRuntime) {
      setState((current) => ({
        ...current,
        emailAgent: markOutlookSyncFailed(current.emailAgent, "Microsoft Graph sign-in is available only in the desktop app.")
      }));
      return;
    }
    try {
      const auth = await startGraphAuth();
      setState((current) => ({
        ...current,
        emailAgent: {
          ...current.emailAgent,
          lastSyncError: undefined,
          lastAction: auth.message
        }
      }));
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await delay(2000);
        const nextStatus = await getGraphConnectionStatus();
        setGraphStatus(nextStatus);
        if (nextStatus.authenticated) {
          setState((current) => ({
            ...current,
            emailAgent: {
              ...current.emailAgent,
              connectorStatus: "connected",
              connectorProfile: nextStatus.profile ?? current.emailAgent.connectorProfile,
              lastAction: "Microsoft Graph mail is connected. Sync Outlook to load live mail."
            }
          }));
          return;
        }
      }
    } catch (error) {
      const message = describeError(error, "Unable to start Microsoft Graph sign-in.");
      setGraphStatus((current) => current ? { ...current, authenticated: false, lastError: message, label: message } : undefined);
      setState((current) => ({
        ...current,
        emailAgent: markOutlookSyncFailed(current.emailAgent, message)
      }));
    }
  }

  async function handleWebSearch(engineId: string, query: string) {
    const result = await launchRaw({ label: `Search: ${query}`, kind: "search", target: buildSearchUrl(engineId, query) });
    setMasterResponse({ message: result.message, routedAgentId: "local-app-launcher-agent" });
    void refreshProductivity();
    return result;
  }

  async function handleCreateTask(input: NewTaskInput) {
    setProductivity(await createTask(input));
  }

  async function handleSetTaskStatus(id: number, status: TaskStatus) {
    setProductivity(await setTaskStatusClient(id, status));
  }

  async function handleDeleteTask(id: number) {
    setProductivity(await deleteTaskClient(id));
  }

  async function handleCreateNote(title: string, body: string) {
    setProductivity(await createNoteClient(title, body));
  }

  async function handleTogglePinNote(note: NoteItem) {
    setProductivity(await updateNoteClient(note.id, { pinned: !note.pinned }));
  }

  async function handleDeleteNote(id: number) {
    setProductivity(await deleteNoteClient(id));
  }

  /** Send a prompt to an AI system: load it via URL where supported, else copy + open. */
  async function sendPromptToAi(systemId: string, prompt: string) {
    const target = findLaunchTarget(systemId);
    if (!target) return;
    const text = prompt.trim();
    if (text && target.promptUrl) {
      await handleOpenUrl(target.promptUrl.replace("{q}", encodeURIComponent(text)));
      setMasterResponse({ message: `Loaded the prompt into ${target.label}.`, routedAgentId: "claude-agent" });
      return;
    }
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = false;
    }
    await handleLaunchTarget(target);
    setMasterResponse({
      message: copied
        ? `${target.label} can't accept a prompt from a link — it's copied to your clipboard, press Ctrl+V to paste.`
        : `Opened ${target.label}.`,
      routedAgentId: "claude-agent"
    });
  }

  async function handleAiSummarizeEmail(messageId: string) {
    setEmailAiStatus(messageId, "Generating complete AI summary with full Outlook context...");
    try {
      const message = await loadFullMessageForAi(messageId);
      const result = await generateEmailAi("summary", message, stateRef.current.emailAgent.connectorProfile);
      applyEmailAiSummary(result, message);
    } catch (error) {
      setEmailAiStatus(messageId, describeError(error, "Unable to generate AI summary."));
    }
  }

  async function handleAiDraftReplyEmail(messageId: string) {
    setEmailAiStatus(messageId, "Generating AI reply with full Outlook context...");
    try {
      const message = await loadFullMessageForAi(messageId);
      const result = await generateEmailAi("reply", message, stateRef.current.emailAgent.connectorProfile);
      applyEmailAiReply(result, message);
    } catch (error) {
      setEmailAiStatus(messageId, describeError(error, "Unable to generate AI reply."));
    }
  }

  /** Turn a free-text prompt into a full draft via Claude, then load it into the new-email draft. */
  async function handleComposeEmailDraft(instruction: string): Promise<EmailComposeResult | undefined> {
    try {
      const result = await composeEmailAi(instruction, stateRef.current.emailAgent.connectorProfile);
      applyComposedEmail(result);
      return result;
    } catch (error) {
      setState((current) => {
        const next = {
          ...current,
          emailAgent: {
            ...current.emailAgent,
            lastAction: describeError(error, "Unable to compose email with Claude.")
          }
        };
        stateRef.current = next;
        return next;
      });
      return undefined;
    }
  }

  function applyComposedEmail(result: EmailComposeResult) {
    const usedFallback = result.source === "local_fallback";
    setState((current) => {
      const drafts = current.emailAgent.drafts.map((draft) =>
        draft.id === "test-email-draft"
          ? {
              ...draft,
              to: result.to.trim(),
              subject: result.subject,
              body: result.body,
              confirmedByUser: false,
              status: "draft" as const
            }
          : draft
      );
      const next = {
        ...current,
        emailAgent: {
          ...current.emailAgent,
          drafts,
          lastAction: usedFallback
            ? "Claude was unavailable. Created a local draft from your prompt; review and rewrite before sending."
            : "Claude composed a new email draft from your prompt. Review, add the recipient, then confirm to send."
        }
      };
      stateRef.current = next;
      return next;
    });
  }

  /** Clear the new-email draft so the user can start a fresh blank email. */
  function handleNewBlankDraft() {
    setState((current) => {
      const drafts = current.emailAgent.drafts.map((draft) =>
        draft.id === "test-email-draft"
          ? { ...draft, to: "", subject: "", body: "", confirmedByUser: false, status: "draft" as const }
          : draft
      );
      const next = {
        ...current,
        emailAgent: { ...current.emailAgent, drafts, lastAction: "Started a new blank email draft." }
      };
      stateRef.current = next;
      return next;
    });
  }

  /** Handle the Command Center intents locally; returns true if it consumed the command. */
  async function executeCommandCenter(command: string): Promise<boolean> {
    const parsed = masterAgent.parse(command);
    const entities = parsed.entities;
    switch (parsed.intent) {
      case "ai_handoff": {
        const system = String(entities.system ?? "claude");
        const target = findLaunchTarget(system);
        if (target) {
          await handleLaunchTarget(target);
          setActiveView("aihub");
          return true;
        }
        return false;
      }
      case "launch_app": {
        const target = findLaunchTarget(String(entities.appId ?? ""));
        if (target) {
          await handleLaunchTarget(target);
          return true;
        }
        return false;
      }
      case "open_url": {
        if (entities.url) {
          await handleOpenUrl(normalizeUrl(String(entities.url)));
          return true;
        }
        return false;
      }
      case "web_search": {
        if (entities.query) {
          await handleWebSearch("google", String(entities.query));
          return true;
        }
        return false;
      }
      case "add_task": {
        if (entities.title) {
          await handleCreateTask({ title: String(entities.title), source: "command" });
          setMasterResponse({ message: `Added task: ${entities.title}`, routedAgentId: "task-agent" });
          setActiveView("workspace");
          return true;
        }
        return false;
      }
      case "add_note": {
        if (entities.body) {
          await handleCreateNote("", String(entities.body));
          setMasterResponse({ message: "Note captured.", routedAgentId: "task-agent" });
          setActiveView("workspace");
          return true;
        }
        return false;
      }
      default:
        return false;
    }
  }

  async function handleCommand(command: string) {
    if (await executeCommandCenter(command)) return;
    const response = await runMasterCommand(command, selectedFile?.id);
    setMasterResponse(response);
    if (response.searchResult) {
      setSearchResult(response.searchResult);
      setActiveView("files");
    }
    if (response.files && response.files.length > 0) {
      setSelectedFile(response.files[0]);
    }
    if (response.agents || response.orgChart) {
      setActiveView("agents");
    }
    if (response.activity) {
      setActiveView("activity");
    }
    if (response.routedAgentId === "email-agent") {
      setActiveView("email");
    }
    if (response.confirmation) {
      setPendingConfirmation(response.confirmation);
    }
    await refresh();
  }

  const handleSearch = useCallback(
    async (query: string) => {
      if (!query.trim()) {
        setSearchResult(undefined);
        setUniversalSearchResult(undefined);
        return;
      }

      const fileResult = await searchFiles(query);
      const searchState: DashboardState = fileResult.files.length > 0 ? { ...state, recentFiles: fileResult.files } : state;
      const result = universalSearch(searchState, query);
      setSearchResult(fileResult);
      setUniversalSearchResult(result);
      setActiveView("search");
      if (result.files[0]) setSelectedFile(result.files[0]);
    },
    [state]
  );

  async function handleIndexFolder() {
    try {
      setSettingsMessage("Indexing selected folder...");
      const nextState = await selectAndIndexFolder();
      setState(nextState);
      setSettingsMessage("Folder indexed and watcher started.");
    } catch (error) {
      setSettingsMessage(error instanceof Error ? error.message : "Unable to index folder.");
    }
  }

  async function handleProposeRename(file: FileRecord) {
    const request = await proposeRename(file.id);
    setPendingConfirmation(request);
  }

  async function handleProposeArchive(file: FileRecord) {
    const request = await proposeArchive(file.id);
    setPendingConfirmation(request);
  }

  async function handleOpenIndexedFile(file: FileRecord) {
    try {
      const result = await openIndexedFile(file.id);
      setMasterResponse({ message: result.message, routedAgentId: "file-finder-organizer-agent" });
    } catch (error) {
      setMasterResponse({
        message: describeError(error, "Unable to open the indexed file."),
        routedAgentId: "file-finder-organizer-agent"
      });
      await refresh();
    }
  }

  async function handleRevealIndexedFile(file: FileRecord) {
    try {
      const result = await revealIndexedFile(file.id);
      setMasterResponse({ message: result.message, routedAgentId: "file-finder-organizer-agent" });
    } catch (error) {
      setMasterResponse({
        message: describeError(error, "Unable to show the indexed file in Explorer."),
        routedAgentId: "file-finder-organizer-agent"
      });
      await refresh();
    }
  }

  async function handleUpdateSafetySettings(settings: SafetySettings) {
    const nextState = await updateSafetySettings(settings);
    setState(nextState);
  }

  async function handleSaveOpenAiSettings(apiKey: string, model: string) {
    try {
      setSettingsMessage("Saving Claude email AI settings...");
      const status = await saveOpenAiApiKey(apiKey, model);
      setOpenAiStatus(status);
      setSettingsMessage(status.configured ? `Claude email AI ready using ${status.model}.` : status.label);
    } catch (error) {
      setSettingsMessage(describeError(error, "Unable to save Claude email AI settings."));
    }
  }

  async function handleProposeStandardFile(draft: StandardFileDraft) {
    const request = await proposeStandardFile(draft);
    setPendingConfirmation(request);
  }

  function handleExportAuditLog() {
    const blob = new Blob([JSON.stringify(state.activity, null, 2)], { type: "application/json" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `master-agent-audit-log-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    setSettingsMessage("Audit log exported.");
  }

  function handleUpdateEmailDraft(updates: Partial<Pick<EmailDraft, "to" | "subject" | "body" | "confirmedByUser">>) {
    setState((current) => ({
      ...current,
      emailAgent: upsertTestDraft(current.emailAgent, updates)
    }));
  }

  function handleUpdateEmailDraftById(draftId: string, updates: Partial<Pick<EmailDraft, "to" | "subject" | "body" | "confirmedByUser">>) {
    setState((current) => ({
      ...current,
      emailAgent: updateDraft(current.emailAgent, draftId, updates)
    }));
  }

  async function handleSyncOutlookConnector() {
    if (outlookSyncingRef.current) return;
    outlookSyncingRef.current = true;
    setOutlookSyncing(true);
    setState((current) => ({
      ...current,
      emailAgent: {
        ...current.emailAgent,
        status: "active",
        lastSyncError: undefined,
        lastAction: "Syncing Outlook mailbox..."
      }
    }));
    try {
      const mailbox = await syncOutlookMailboxPages(state.emailAgent.selectedFolderId, OUTLOOK_INITIAL_SYNC_MAX_MESSAGES);
      setState((current) => {
        const emailAgent = syncOutlookConnector(current.emailAgent, mailbox.messages, {
          append: false,
          offset: mailbox.offset,
          limit: mailbox.limit,
          profile: mailbox.profile,
          folders: mailbox.folders,
          folderId: mailbox.folderId,
          totalCount: mailbox.totalCount,
          source: mailbox.source
        });
        return {
          ...current,
          emailAgent,
          activity: [
            {
              id: Date.now(),
              timestamp: new Date().toISOString(),
              requestingAgent: "master-agent",
              actingAgent: "email-agent",
              actionType: "sync_outlook_connector",
              targetType: "email",
              confirmationStatus: "not_required",
              result: emailAgent.lastAction
            },
            ...current.activity
          ]
        };
      });
    } catch (error) {
      const message = describeError(error, "Unable to sync Outlook.");
      setState((current) => ({
        ...current,
        emailAgent: markOutlookSyncFailed(current.emailAgent, message)
      }));
    } finally {
      outlookSyncingRef.current = false;
      setOutlookSyncing(false);
    }
  }

  async function handleAutoSyncOutlookConnector() {
    if (outlookSyncingRef.current) return;
    outlookSyncingRef.current = true;
    setOutlookSyncing(true);
    setState((current) => ({
      ...current,
      emailAgent: {
        ...current.emailAgent,
        status: "active",
        lastSyncError: undefined,
        lastAction: "Auto-syncing Outlook mailbox..."
      }
    }));
    try {
      const loadedCount = Math.max(
        OUTLOOK_PAGE_SIZE,
        Math.min(state.emailAgent.inbox.length || OUTLOOK_PAGE_SIZE, OUTLOOK_AUTO_SYNC_MAX_MESSAGES)
      );
      const mailbox = await syncOutlookMailboxPages(state.emailAgent.selectedFolderId, loadedCount);
      setState((current) => ({
        ...current,
        emailAgent: syncOutlookConnector(current.emailAgent, mailbox.messages, {
          append: false,
          offset: mailbox.offset,
          limit: mailbox.limit,
          profile: mailbox.profile,
          folders: mailbox.folders,
          folderId: mailbox.folderId,
          totalCount: mailbox.totalCount,
          source: mailbox.source
        })
      }));
    } catch (error) {
      const message = describeError(error, "Unable to auto-sync Outlook.");
      setState((current) => ({
        ...current,
        emailAgent: markOutlookSyncFailed(current.emailAgent, message)
      }));
    } finally {
      outlookSyncingRef.current = false;
      setOutlookSyncing(false);
    }
  }

  async function handleLoadMoreOutlookMailbox() {
    if (outlookSyncingRef.current) return;
    outlookSyncingRef.current = true;
    setOutlookSyncing(true);
    try {
      const offset = state.emailAgent.inbox.length;
      const mailbox = await syncOutlookMailboxPage(offset, OUTLOOK_PAGE_SIZE, state.emailAgent.selectedFolderId);
      setState((current) => {
        const emailAgent = syncOutlookConnector(current.emailAgent, mailbox.messages, {
          append: true,
          offset: mailbox.offset,
          limit: mailbox.limit,
          profile: mailbox.profile,
          folders: mailbox.folders,
          folderId: mailbox.folderId,
          totalCount: mailbox.totalCount,
          source: mailbox.source
        });
        return {
          ...current,
          emailAgent,
          activity: [
            {
              id: Date.now(),
              timestamp: new Date().toISOString(),
              requestingAgent: "master-agent",
              actingAgent: "email-agent",
              actionType: "sync_outlook_connector",
              targetType: "email",
              confirmationStatus: "not_required",
              result: emailAgent.lastAction
            },
            ...current.activity
          ]
        };
      });
    } catch (error) {
      const message = describeError(error, "Unable to load more Outlook mail.");
      setState((current) => ({
        ...current,
        emailAgent: markOutlookSyncFailed(current.emailAgent, message)
      }));
    } finally {
      outlookSyncingRef.current = false;
      setOutlookSyncing(false);
    }
  }

  async function handleSelectOutlookFolder(folderId: string) {
    if (outlookSyncingRef.current) return;
    outlookSyncingRef.current = true;
    setOutlookSyncing(true);
    try {
      const mailbox = await syncOutlookMailboxPages(folderId || undefined, OUTLOOK_INITIAL_SYNC_MAX_MESSAGES);
      setState((current) => ({
        ...current,
        emailAgent: syncOutlookConnector(current.emailAgent, mailbox.messages, {
          append: false,
          offset: mailbox.offset,
          limit: mailbox.limit,
          profile: mailbox.profile,
          folders: mailbox.folders,
          folderId: mailbox.folderId,
          totalCount: mailbox.totalCount,
          source: mailbox.source
        })
      }));
    } catch (error) {
      const message = describeError(error, "Unable to open Outlook folder.");
      setState((current) => ({
        ...current,
        emailAgent: markOutlookSyncFailed(current.emailAgent, message)
      }));
    } finally {
      outlookSyncingRef.current = false;
      setOutlookSyncing(false);
    }
  }

  async function handleCreateOutlookDraft(draft: EmailDraft) {
    if (!draft.to.trim() || !draft.confirmedByUser) {
      setState((current) => ({
        ...current,
        emailAgent: {
          ...current.emailAgent,
          lastAction: "Recipient and confirmation are required before creating an Outlook draft."
        }
      }));
      return;
    }
    const result = await createOutlookDraft(draft);
    setState((current) => {
      const emailAgent = markDraftSaved(current.emailAgent, draft.id, result.result);
      return {
        ...current,
        emailAgent,
        activity: [
          {
            id: Date.now(),
            timestamp: new Date().toISOString(),
            requestingAgent: "master-agent",
            actingAgent: "email-agent",
            actionType: "draft_email",
            targetType: "email",
            targetId: draft.sourceMessageId ?? draft.id,
            confirmationStatus: "confirmed",
            result: result.result
          },
          ...current.activity
        ]
      };
    });
  }

  async function handleSendOutlookDraft(draft: EmailDraft) {
    if (!draft.to.trim() || !draft.confirmedByUser) {
      setState((current) => ({
        ...current,
        emailAgent: {
          ...current.emailAgent,
          lastAction: "Recipient and confirmation are required before sending through Outlook."
        }
      }));
      return;
    }
    const result = await sendOutlookDraft(draft);
    setState((current) => {
      const emailAgent = markDraftSent(current.emailAgent, draft.id, result.result);
      return {
        ...current,
        emailAgent,
        activity: [
          {
            id: Date.now(),
            timestamp: new Date().toISOString(),
            requestingAgent: "master-agent",
            actingAgent: "email-agent",
            actionType: "send_email",
            targetType: "email",
            targetId: draft.sourceMessageId ?? draft.id,
            confirmationStatus: "confirmed",
            result: result.result
          },
          ...current.activity
        ]
      };
    });
  }

  function handleSearchOutlookMailbox(query: string) {
    setState((current) => ({
      ...current,
      emailAgent: searchOutlookMailbox(current.emailAgent, query)
    }));
  }

  async function handleSelectOutlookMessage(messageId: string) {
    setState((current) => ({
      ...current,
      emailAgent: selectOutlookMessage(current.emailAgent, messageId)
    }));
    try {
      const details = await fetchOutlookMessageDetails(messageId);
      setState((current) => ({
        ...current,
        emailAgent: applyOutlookMessageDetails(current.emailAgent, details)
      }));
    } catch (error) {
      setState((current) => ({
        ...current,
        emailAgent: {
          ...current.emailAgent,
          lastAction: describeError(error, "Unable to load full Outlook message details.")
        }
      }));
    }
  }

  function setEmailAiStatus(messageId: string, message: string) {
    setState((current) => ({
      ...current,
      emailAgent: {
        ...current.emailAgent,
        selectedMessageId: messageId,
        lastAction: message
      }
    }));
  }

  async function loadFullMessageForAi(messageId: string): Promise<EmailMailboxMessage> {
    const cached = stateRef.current.emailAgent.inbox.find((candidate) => candidate.id === messageId);
    if (!cached) throw new Error("No Outlook message is selected.");
    if (cached.body?.trim()) return cached;

    const details = await fetchOutlookMessageDetails(messageId);
    setState((current) => {
      const next = {
        ...current,
        emailAgent: applyOutlookMessageDetails(current.emailAgent, details)
      };
      stateRef.current = next;
      return next;
    });
    return details.message;
  }

  function applyEmailAiSummary(result: EmailAiResult, message: EmailMailboxMessage) {
    const usedFallback = result.source === "local_fallback";
    const sourceLabel = usedFallback ? "local fallback" : "Claude";
    setState((current) => {
      const summary = {
        id: `summary-${message.id}`,
        messageId: message.id,
        subject: message.subject,
        participants: [message.from, ...message.to],
        summary: result.text,
        source: result.source,
        receivedAt: message.receivedAt,
        webLink: message.webLink,
        createdAt: new Date().toISOString()
      };
      const summaries = [summary, ...current.emailAgent.summaries.filter((candidate) => candidate.messageId !== message.id)];
      return {
        ...current,
        emailAgent: {
          ...current.emailAgent,
          summaries,
          searchResults: searchEmailSummaries({ ...current.emailAgent, summaries }, current.emailAgent.searchQuery).searchResults,
          selectedMessageId: message.id,
          lastAction: usedFallback
            ? `Claude was unavailable. Generated a local fallback summary for "${message.subject}" from the synced email text.`
            : `Claude reviewed the email chain and generated a summary for "${message.subject}".`
        },
        activity: [
          {
            id: Date.now(),
            timestamp: new Date().toISOString(),
            requestingAgent: "master-agent",
            actingAgent: "email-agent",
            actionType: "ai_summarize_email",
            targetType: "email",
            targetId: message.id,
            confirmationStatus: "not_required",
            result: `Generated ${sourceLabel} summary for Outlook message: ${message.subject}`
          },
          ...current.activity
        ]
      };
    });
  }

  function applyEmailAiReply(result: EmailAiResult, message: EmailMailboxMessage) {
    const usedFallback = result.source === "local_fallback";
    const sourceLabel = usedFallback ? "local fallback" : "Claude";
    const draft: EmailDraft = {
      id: `reply-${message.id}`,
      kind: "reply",
      sourceMessageId: message.id,
      to: message.fromEmail,
      subject: replySubject(message.subject),
      body: result.text,
      status: "draft",
      requiresConfirmation: true,
      confirmedByUser: false,
      createdAt: new Date().toISOString()
    };
    setState((current) => ({
      ...current,
      emailAgent: {
        ...current.emailAgent,
        drafts: [draft, ...current.emailAgent.drafts.filter((candidate) => candidate.id !== draft.id)],
        selectedMessageId: message.id,
        lastAction: usedFallback
          ? `Claude was unavailable. Generated a local fallback reply draft for "${message.subject}" from the synced email text; review before sending.`
          : `Claude reviewed the email chain and generated a reply draft for "${message.subject}". Confirm before sending.`
      },
      activity: [
        {
          id: Date.now(),
          timestamp: new Date().toISOString(),
          requestingAgent: "master-agent",
          actingAgent: "email-agent",
          actionType: "ai_draft_email",
          targetType: "email",
          targetId: message.id,
          confirmationStatus: "pending",
          result: `Generated ${sourceLabel} reply draft for Outlook message: ${message.subject}`
        },
        ...current.activity
      ]
    }));
  }

  function replySubject(subject: string): string {
    return subject.toLowerCase().startsWith("re:") ? subject : `Re: ${subject}`;
  }

  async function handleRunOutlookMessageAction(request: OutlookMessageActionRequest) {
    let result;
    try {
      result = await runOutlookMessageAction(request);
    } catch (error) {
      const message = describeError(error, `Unable to ${request.action.replace(/_/g, " ")} the Outlook message.`);
      setState((current) => ({
        ...current,
        emailAgent: { ...current.emailAgent, lastAction: message }
      }));
      return;
    }
    setState((current) => {
      const emailAgent = applyOutlookMessageAction(current.emailAgent, result);
      return {
        ...current,
        emailAgent,
        activity: [
          {
            id: Date.now(),
            timestamp: new Date().toISOString(),
            requestingAgent: "master-agent",
            actingAgent: "email-agent",
            actionType: `outlook_${request.action}`,
            targetType: "email",
            targetId: request.messageId,
            confirmationStatus: request.confirmed ? "confirmed" : "not_required",
            result: result.result
          },
          ...current.activity
        ]
      };
    });
    // Reconcile against Outlook so the list reflects the real mailbox state
    // (not just an optimistic guess) after delete/archive/move.
    if (result.removedFromCurrentView) {
      window.setTimeout(() => void handleAutoSyncOutlookConnector(), 600);
    }
  }

  function handleSummarizeOutlookMessage(messageId: string) {
    setState((current) => {
      const emailAgent = summarizeOutlookMessage(current.emailAgent, messageId);
      const message = current.emailAgent.inbox.find((candidate) => candidate.id === messageId);
      return {
        ...current,
        emailAgent,
        activity: [
          {
            id: Date.now(),
            timestamp: new Date().toISOString(),
            requestingAgent: "master-agent",
            actingAgent: "email-agent",
            actionType: "summarize_email",
            targetType: "email",
            targetId: messageId,
            confirmationStatus: "not_required",
            result: message ? `Summarized Outlook connector message: ${message.subject}` : "No connector message was selected."
          },
          ...current.activity
        ]
      };
    });
  }

  function handleUpdateDraftConfirmation(draftId: string, confirmedByUser: boolean) {
    setState((current) => ({
      ...current,
      emailAgent: updateDraftConfirmation(current.emailAgent, draftId, confirmedByUser)
    }));
  }

  function handleRecordSentEmail() {
    setState((current) => ({
      ...current,
      emailAgent: recordSentTestEmail(current.emailAgent),
      activity: [
        {
          id: Date.now(),
          timestamp: new Date().toISOString(),
          requestingAgent: "master-agent",
          actingAgent: "email-agent",
          actionType: "record_email_summary",
          targetType: "email",
          targetId: "test-email-draft",
          previousValue: "ready_to_send",
          proposedValue: "sent_recorded",
          confirmationStatus: "confirmed",
          result: "Recorded Outlook Web test email summary locally."
        },
        ...current.activity
      ]
    }));
  }

  function handleSearchEmail(query: string) {
    setState((current) => ({
      ...current,
      emailAgent: searchEmailSummaries(current.emailAgent, query)
    }));
  }

  async function handleResolveConfirmation(confirmed: boolean) {
    if (!pendingConfirmation) return;
    const request = pendingConfirmation;
    try {
      const nextState = await resolveConfirmation(request.actionLogId, confirmed);
      setPendingConfirmation(undefined);
      setState((current) => ({ ...nextState, emailAgent: current.emailAgent }));
      const nextSelected = selectedFile
        ? findFileInState(nextState, selectedFile.id)
        : request.proposedPath
          ? findFileByPath(nextState, request.proposedPath)
          : undefined;
      setSelectedFile(nextSelected);
      setSearchResult(undefined);
      setUniversalSearchResult(undefined);
      setMasterResponse({
        message: confirmationResultMessage(nextState, request.actionLogId, confirmed),
        routedAgentId: "file-finder-organizer-agent"
      });
      await refresh();
    } catch (error) {
      setMasterResponse({
        message: describeError(error, "Unable to resolve the confirmation."),
        routedAgentId: "file-finder-organizer-agent"
      });
    }
  }

  return (
    <div className="app-shell">
      <Sidebar activeView={activeView} onChangeView={setActiveView} />
      <div className="workspace">
        <TopBar state={state} onCommand={handleCommand} onSearch={handleSearch} onRefresh={refresh} onOpenPalette={() => setPaletteOpen(true)} />
        {masterResponse && (
          <div className="master-response" role="status">
            <strong>Master Agent</strong>
            <span>{masterResponse.message}</span>
          </div>
        )}
        <main className="main-area">
          <section className="main-view">
            {activeView === "home" && (
              <TodayCommandCenter
                state={state}
                productivity={productivity}
                isDesktopRuntime={desktopRuntime}
                isOutlookSyncing={outlookSyncing}
                onNavigate={setActiveView}
                onSelectFile={setSelectedFile}
                onOpenEmailMessage={(messageId) => {
                  setActiveView("email");
                  void handleSelectOutlookMessage(messageId);
                }}
                onRefresh={refresh}
                onSyncOutlook={handleSyncOutlookConnector}
              />
            )}
            {activeView === "inbox" && (
              <UnifiedInboxView
                state={state}
                productivity={productivity}
                onNavigate={setActiveView}
                onSelectFile={setSelectedFile}
                onOpenEmailMessage={(messageId) => {
                  setActiveView("email");
                  void handleSelectOutlookMessage(messageId);
                }}
                onRefresh={refresh}
                onSyncOutlook={handleSyncOutlookConnector}
                isOutlookSyncing={outlookSyncing}
                isDesktopRuntime={desktopRuntime}
              />
            )}
            {activeView === "sprint" && (
              <ReviewSprintView
                state={state}
                productivity={productivity}
                selectedFile={selectedFile}
                onSelectFile={setSelectedFile}
                onProposeRename={handleProposeRename}
                onProposeArchive={handleProposeArchive}
              />
            )}
            {activeView === "launcher" && (
              <LauncherView
                recentLaunches={productivity.recentLaunches}
                isDesktopRuntime={desktopRuntime}
                onLaunch={handleLaunchTarget}
                onOpenUrl={handleOpenUrl}
                onWebSearch={handleWebSearch}
              />
            )}
            {activeView === "aihub" && <AiHubView selectedFile={selectedFile} onLaunch={handleLaunchTarget} onOpenUrl={handleOpenUrl} />}
            {activeView === "workspace" && (
              <WorkspaceView
                snapshot={productivity}
                onCreateTask={handleCreateTask}
                onSetTaskStatus={handleSetTaskStatus}
                onDeleteTask={handleDeleteTask}
                onCreateNote={handleCreateNote}
                onTogglePinNote={handleTogglePinNote}
                onDeleteNote={handleDeleteNote}
              />
            )}
            {activeView === "files" && (
              <FileExplorer files={state.recentFiles} searchResult={searchResult} selectedFile={selectedFile} onSelectFile={setSelectedFile} />
            )}
            {activeView === "search" && (
              <UniversalSearchResults result={universalSearchResult} allFiles={state.recentFiles} selectedFile={selectedFile} onSelectFile={setSelectedFile} />
            )}
            {activeView === "review" && (
              <ReviewQueue
                state={state}
                selectedFile={selectedFile}
                onSelectFile={setSelectedFile}
                onProposeRename={handleProposeRename}
                onProposeArchive={handleProposeArchive}
              />
            )}
            {activeView === "agents" && <AgentOrgChart orgChart={state.orgChart} />}
            {activeView === "email" && (
              <EmailWorkspace
                state={state.emailAgent}
                isSyncing={outlookSyncing}
                isDesktopRuntime={desktopRuntime}
                isAutoSyncEnabled={outlookAutoSync}
                autoSyncIntervalSeconds={OUTLOOK_AUTO_SYNC_MS / 1000}
                graphStatus={graphStatus}
                openAiStatus={openAiStatus}
                onConnectGraph={handleConnectGraph}
                onToggleAutoSync={setOutlookAutoSync}
                onSyncConnector={handleSyncOutlookConnector}
                onLoadMoreMailbox={handleLoadMoreOutlookMailbox}
                onSelectFolder={handleSelectOutlookFolder}
                onSearchMailbox={handleSearchOutlookMailbox}
                onSelectMessage={handleSelectOutlookMessage}
                onSummarizeMessage={handleSummarizeOutlookMessage}
                onAiSummarize={handleAiSummarizeEmail}
                onAiDraftReply={handleAiDraftReplyEmail}
                onComposeDraft={handleComposeEmailDraft}
                onNewBlankDraft={handleNewBlankDraft}
                onOpenUrl={handleOpenUrl}
                onRunMessageAction={handleRunOutlookMessageAction}
                onUpdateDraft={handleUpdateEmailDraft}
                onUpdateDraftById={handleUpdateEmailDraftById}
                onUpdateDraftConfirmation={handleUpdateDraftConfirmation}
                onCreateOutlookDraft={handleCreateOutlookDraft}
                onSendOutlookDraft={handleSendOutlookDraft}
                onRecordSent={handleRecordSentEmail}
                onSearchSummaries={handleSearchEmail}
              />
            )}
            {activeView === "departments" && <DepartmentCards departments={state.departments} />}
            {activeView === "ai" && <AiWorkView state={state} onSelectFile={setSelectedFile} />}
            {activeView === "activity" && <ActivityLog entries={state.activity} />}
            {activeView === "health" && (
              <HealthView
                state={state}
                productivity={productivity}
                graphStatus={graphStatus}
                openAiStatus={openAiStatus}
                runtimeInfo={runtimeInfo}
                isDesktopRuntime={desktopRuntime}
                isOutlookSyncing={outlookSyncing}
                isAutoSyncEnabled={outlookAutoSync}
                onRefresh={refresh}
                onSyncOutlook={handleSyncOutlookConnector}
                onConnectGraph={handleConnectGraph}
                onNavigateSettings={() => setActiveView("settings")}
              />
            )}
            {activeView === "settings" && (
              <SettingsPanel
                watchedFolders={state.watchedFolders}
                safetySettings={state.safetySettings}
                onIndexFolder={handleIndexFolder}
                onUpdateSafetySettings={handleUpdateSafetySettings}
                openAiStatus={openAiStatus}
                onSaveOpenAiSettings={handleSaveOpenAiSettings}
                onProposeStandardFile={handleProposeStandardFile}
                onExportAuditLog={handleExportAuditLog}
                statusMessage={settingsMessage}
              />
            )}
          </section>
          <PreviewPanel
            file={selectedFile}
            preview={selectedPreview}
            onProposeRename={handleProposeRename}
            onProposeArchive={handleProposeArchive}
            onOpenFile={handleOpenIndexedFile}
            onRevealFile={handleRevealIndexedFile}
          />
        </main>
      </div>
      <ConfirmationModal request={pendingConfirmation} onResolve={handleResolveConfirmation} />
      <CommandPalette
        isOpen={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigate={setActiveView}
        onRunCommand={(text) => void handleCommand(text)}
        onLaunch={(target) => void handleLaunchTarget(target)}
        onOpenUrl={(url) => void handleOpenUrl(normalizeUrl(url))}
        onWebSearch={(query) => void handleWebSearch("google", query)}
        onAddTask={(title) => {
          void handleCreateTask({ title, source: "palette" });
          setActiveView("workspace");
        }}
        onAddNote={(body) => {
          void handleCreateNote("", body);
          setActiveView("workspace");
        }}
      />
    </div>
  );
}

function findFileInState(state: DashboardState, fileId: number): FileRecord | undefined {
  return [
    ...state.recentFiles,
    ...state.renameReviewFiles,
    ...state.versionReviewFiles,
    ...state.crossFunctionalFiles,
    ...state.aiTaggedFiles
  ].find((file) => file.id === fileId);
}

function findFileByPath(state: DashboardState, path: string): FileRecord | undefined {
  return [
    ...state.recentFiles,
    ...state.renameReviewFiles,
    ...state.versionReviewFiles,
    ...state.crossFunctionalFiles,
    ...state.aiTaggedFiles
  ].find((file) => file.currentPath === path);
}

function confirmationResultMessage(state: DashboardState, actionLogId: number, confirmed: boolean): string {
  if (!confirmed) return "File action cancelled.";
  const entry = state.activity.find((activity) => activity.id === actionLogId);
  return entry?.result ?? "File action completed.";
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "").trim();
    if (message) return message;
  }
  return fallback;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function syncOutlookMailboxPages(folderId: string | undefined, maxMessages: number): Promise<OutlookMailboxSyncResult> {
  const messages: OutlookMailboxSyncResult["messages"] = [];
  let offset = 0;
  let latest: OutlookMailboxSyncResult | undefined;
  while (offset < maxMessages) {
    const limit = Math.min(OUTLOOK_PAGE_SIZE, maxMessages - offset);
    const page = await syncOutlookMailboxPage(offset, limit, folderId);
    latest = page;
    messages.push(...page.messages);
    offset += page.messages.length;
    const reachedEnd = page.messages.length === 0 || messages.length >= page.totalCount || page.messages.length < limit;
    if (reachedEnd) break;
  }
  if (!latest) {
    throw new Error("Outlook did not return a mailbox page.");
  }
  return {
    ...latest,
    messages,
    offset: 0,
    limit: messages.length || latest.limit
  };
}

function loadCachedEmailAgent(): EmailAgentState | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(EMAIL_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as EmailAgentState;
    if (!parsed || !Array.isArray(parsed.inbox) || !Array.isArray(parsed.drafts)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function persistEmailAgent(emailAgent: EmailAgentState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(EMAIL_CACHE_KEY, JSON.stringify(emailAgent));
  } catch {
    // Local cache is a convenience; the live Outlook path remains the source of truth.
  }
}

function mergeCachedEmailAgent(current: EmailAgentState, cached?: EmailAgentState): EmailAgentState {
  if (!cached) return current;
  const hasCachedMail = cached.inbox.length > 0;
  return {
    ...current,
    ...cached,
    status: "ready",
    connectorStatus: hasCachedMail ? cached.connectorStatus : "not_checked",
    lastSyncError: undefined,
    lastAction: hasCachedMail ? `Loaded ${cached.inbox.length} cached Outlook messages. Sync to refresh.` : current.lastAction
  };
}
