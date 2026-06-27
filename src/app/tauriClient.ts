import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { fileAgent } from "../agents/file-finder-organizer/fileAgent";
import { masterAgent } from "../agents/master/masterAgent";
import { buildMockDashboardState, mockFiles } from "./mockData";
import { createStandardFilename } from "../services/naming/namingService";
import type {
  ConfirmationRequest,
  AppRuntimeInfo,
  ClaudeHubMode,
  ClaudeHubResult,
  DashboardState,
  EmailDraft,
  EmailAiAction,
  EmailAiResult,
  EmailComposeResult,
  EmailConnectorProfile,
  EmailMailboxMessage,
  GraphAuthStartResult,
  GraphConnectionStatus,
  LaunchResult,
  OpenAiConnectionStatus,
  FilePreview,
  MasterAgentResponse,
  OutlookDraftResult,
  OutlookMessageActionRequest,
  OutlookMessageActionResult,
  OutlookMessageDetailsResult,
  OutlookMailboxSyncResult,
  SafetySettings,
  SearchResult,
  StandardFileDraft
} from "../types";

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

let browserSnapshot = buildMockDashboardState();
const browserPendingConfirmations = new Map<
  number,
  {
    action: "rename" | "archive" | "standard";
    request: ConfirmationRequest;
  }
>();

export function isRunningInTauri(): boolean {
  return typeof window !== "undefined" && Boolean(window.__TAURI_INTERNALS__);
}

export async function initializeDashboard(): Promise<DashboardState> {
  if (isRunningInTauri()) {
    return invoke<DashboardState>("initialize_app");
  }
  browserSnapshot = buildMockDashboardState();
  return browserSnapshot;
}

export async function getDashboardState(): Promise<DashboardState> {
  if (isRunningInTauri()) {
    return invoke<DashboardState>("get_dashboard_state");
  }
  browserSnapshot = { ...browserSnapshot, lastUpdated: new Date().toISOString() };
  return browserSnapshot;
}

export async function getAppRuntimeInfo(): Promise<AppRuntimeInfo> {
  if (isRunningInTauri()) {
    return invoke<AppRuntimeInfo>("get_app_runtime_info");
  }
  return {
    appName: "Master Agent Dashboard",
    appVersion: "browser-preview",
    executablePath: "Browser preview",
    databasePath: "Browser preview",
    dataDir: "Browser preview",
    runtime: "browser-preview"
  };
}

export async function runMasterCommand(command: string, selectedFileId?: number): Promise<MasterAgentResponse> {
  if (isRunningInTauri()) {
    return invoke<MasterAgentResponse>("run_master_command", { command, selectedFileId });
  }

  const localAnswer = masterAgent.answerLocally(command);
  if (localAnswer.routedAgentId === "file-finder-organizer-agent") {
    const fileAnswer = fileAgent.searchLocalSnapshot(command, browserSnapshot.recentFiles);
    browserSnapshot = {
      ...browserSnapshot,
      activeSearches: fileAnswer.searchResult ? [fileAnswer.searchResult] : browserSnapshot.activeSearches,
      lastUpdated: new Date().toISOString()
    };
    return fileAnswer;
  }

  return localAnswer;
}

export async function searchFiles(query: string): Promise<SearchResult> {
  if (isRunningInTauri()) {
    return invoke<SearchResult>("search_files", { query });
  }
  const response = fileAgent.searchLocalSnapshot(query, browserSnapshot.recentFiles);
  return response.searchResult ?? { files: [], total: 0, query, explanation: "No local browser results." };
}

export async function previewFile(fileId: number): Promise<FilePreview> {
  if (isRunningInTauri()) {
    return invoke<FilePreview>("preview_file", { fileId });
  }
  const file = browserSnapshot.recentFiles.find((candidate) => candidate.id === fileId) ?? mockFiles[0];
  return {
    file,
    previewKind: file.extension === ".md" ? "markdown" : "metadata",
    previewText:
      file.extension === ".md"
        ? "# Local browser preview\n\nDesktop mode reads actual file contents through Tauri."
        : "Desktop mode will show extracted text or metadata for this file.",
    metadata: {
      path: file.currentPath,
      size: file.size,
      modifiedAt: file.modifiedAt,
      department: file.detectedDepartment ?? null
    },
    extractionStatus: "partial"
  };
}

export async function openIndexedFile(fileId: number): Promise<LaunchResult> {
  if (isRunningInTauri()) {
    return invoke<LaunchResult>("open_indexed_file", { fileId });
  }
  throw new Error("Opening indexed files is available only in the desktop app.");
}

export async function revealIndexedFile(fileId: number): Promise<LaunchResult> {
  if (isRunningInTauri()) {
    return invoke<LaunchResult>("reveal_indexed_file", { fileId });
  }
  throw new Error("Showing indexed files in Explorer is available only in the desktop app.");
}

export async function selectAndIndexFolder(): Promise<DashboardState> {
  if (!isRunningInTauri()) {
    throw new Error("Folder selection is available in the Tauri desktop app. Browser preview uses demo data.");
  }

  const selected = await open({
    directory: true,
    multiple: false,
    title: "Select a folder for the File Finder and Organizer Agent"
  });

  if (!selected || Array.isArray(selected)) {
    return getDashboardState();
  }

  return invoke<DashboardState>("index_folder", { path: selected });
}

export async function proposeRename(fileId: number): Promise<ConfirmationRequest> {
  if (isRunningInTauri()) {
    return invoke<ConfirmationRequest>("propose_rename", { fileId });
  }
  const file = browserSnapshot.recentFiles.find((candidate) => candidate.id === fileId);
  if (!file) throw new Error("No file selected.");
  const request = {
    actionLogId: Date.now(),
    prompt: "Confirm file rename",
    currentFilename: file.currentName,
    proposedFilename: file.suggestedRename ?? file.currentName,
    currentPath: file.currentPath,
    proposedPath: file.currentPath.replace(file.currentName, file.suggestedRename ?? file.currentName),
    currentDepartment: file.detectedDepartment,
    proposedDepartment: file.detectedDepartment,
    reason: "Browser fallback generated this proposal from local naming rules.",
    confidence: 0.76,
    impactedRelatedFiles: []
  };
  browserPendingConfirmations.set(request.actionLogId, { action: "rename", request });
  return request;
}

export async function proposeArchive(fileId: number): Promise<ConfirmationRequest> {
  if (isRunningInTauri()) {
    return invoke<ConfirmationRequest>("propose_archive", { fileId });
  }
  const file = browserSnapshot.recentFiles.find((candidate) => candidate.id === fileId);
  if (!file) throw new Error("No file selected.");
  const request = {
    actionLogId: Date.now(),
    prompt: "Confirm archive proposal",
    currentFilename: file.currentName,
    proposedFilename: file.currentName,
    currentPath: file.currentPath,
    proposedPath: file.currentPath.replace(file.currentName, `Archive\\${file.currentName}`),
    currentDepartment: file.detectedDepartment,
    proposedDepartment: file.detectedDepartment,
    reason: "Browser fallback prepared an archive proposal. Desktop mode will back up before moving.",
    confidence: 0.66,
    impactedRelatedFiles: []
  };
  browserPendingConfirmations.set(request.actionLogId, { action: "archive", request });
  return request;
}

export async function updateSafetySettings(settings: SafetySettings): Promise<DashboardState> {
  if (isRunningInTauri()) {
    return invoke<DashboardState>("update_safety_settings", { settings });
  }
  browserSnapshot = {
    ...browserSnapshot,
    safetySettings: settings,
    lastUpdated: new Date().toISOString()
  };
  return browserSnapshot;
}

export async function proposeStandardFile(draft: StandardFileDraft): Promise<ConfirmationRequest> {
  if (isRunningInTauri()) {
    return invoke<ConfirmationRequest>("propose_standard_file", { draft });
  }
  const proposal = createStandardFilename(draft);
  const request = {
    actionLogId: Date.now(),
    prompt: "Confirm standard file creation",
    currentFilename: "New file",
    proposedFilename: proposal.filename,
    currentPath: draft.folderPath ?? "Choose folder in desktop mode",
    proposedPath: proposal.fullPath ?? proposal.filename,
    currentDepartment: "Unassigned",
    proposedDepartment: draft.department,
    reason: proposal.reason,
    confidence: proposal.confidence,
    impactedRelatedFiles: []
  };
  browserPendingConfirmations.set(request.actionLogId, { action: "standard", request });
  return request;
}

export async function resolveConfirmation(actionLogId: number, confirmed: boolean): Promise<DashboardState> {
  if (isRunningInTauri()) {
    return invoke<DashboardState>("resolve_confirmation", { actionLogId, confirmed });
  }
  const pending = browserPendingConfirmations.get(actionLogId);
  if (confirmed && pending?.action === "rename") {
    browserSnapshot = applyBrowserPreviewRename(browserSnapshot, pending.request);
  }
  browserPendingConfirmations.delete(actionLogId);
  browserSnapshot = {
    ...browserSnapshot,
    lastUpdated: new Date().toISOString(),
    activity: [
      {
        id: actionLogId,
        timestamp: new Date().toISOString(),
        requestingAgent: "Master Agent",
        actingAgent: "File Finder and Organizer Agent",
        actionType: "browser_confirmation",
        confirmationStatus: confirmed ? "confirmed" : "cancelled",
        result: confirmed ? "Browser demo acknowledged confirmation without changing files." : "Browser demo cancelled the proposed action."
      },
      ...browserSnapshot.activity
    ]
  };
  return browserSnapshot;
}

export async function syncOutlookMailboxPage(offset = 0, limit = 100, folderId?: string): Promise<OutlookMailboxSyncResult> {
  if (isRunningInTauri()) {
    return invoke<OutlookMailboxSyncResult>("sync_outlook_mailbox", { offset, limit, folderId });
  }
  throw new Error("Live Outlook sync is available only in the desktop app. The browser preview cannot access Outlook.");
}

export async function getGraphConnectionStatus(): Promise<GraphConnectionStatus> {
  if (isRunningInTauri()) {
    return invoke<GraphConnectionStatus>("get_graph_connection_status");
  }
  return {
    configured: true,
    authenticated: false,
    tenantId: "Lenztx.onmicrosoft.com",
    clientId: "c5d64e4b-6ba4-4485-89de-bbf9cda43eb8",
    scopes: ["offline_access", "User.Read", "Mail.ReadWrite", "Mail.Send"],
    label: "Microsoft Graph is configured, but connect from the desktop app."
  };
}

export async function startGraphAuth(): Promise<GraphAuthStartResult> {
  if (isRunningInTauri()) {
    return invoke<GraphAuthStartResult>("start_graph_auth");
  }
  throw new Error("Microsoft Graph sign-in is available only in the desktop app.");
}

export async function getOpenAiConnectionStatus(): Promise<OpenAiConnectionStatus> {
  if (isRunningInTauri()) {
    return invoke<OpenAiConnectionStatus>("get_openai_connection_status");
  }
  return {
    configured: false,
    ready: false,
    model: "claude-sonnet-4-6",
    source: "missing",
    label: "Claude API is available only in the desktop app."
  };
}

export async function saveOpenAiApiKey(apiKey: string, model?: string): Promise<OpenAiConnectionStatus> {
  if (isRunningInTauri()) {
    return invoke<OpenAiConnectionStatus>("save_openai_api_key", { apiKey, model });
  }
  throw new Error("Claude API settings are available only in the desktop app.");
}

export async function clearOpenAiApiKey(): Promise<OpenAiConnectionStatus> {
  if (isRunningInTauri()) {
    return invoke<OpenAiConnectionStatus>("clear_openai_api_key");
  }
  throw new Error("Claude API settings are available only in the desktop app.");
}

export async function generateEmailAi(
  action: EmailAiAction,
  message: EmailMailboxMessage,
  profile?: EmailConnectorProfile
): Promise<EmailAiResult> {
  if (isRunningInTauri()) {
    return invoke<EmailAiResult>("generate_email_ai", { action, message, profile });
  }
  throw new Error("Claude API email actions are available only in the desktop app.");
}

export async function composeEmailAi(
  instruction: string,
  profile?: EmailConnectorProfile
): Promise<EmailComposeResult> {
  if (isRunningInTauri()) {
    return invoke<EmailComposeResult>("compose_email_ai", { instruction, profile });
  }
  throw new Error("Claude email compose is available only in the desktop app.");
}

export async function generateClaudeHub(
  prompt: string,
  mode: ClaudeHubMode,
  context?: string
): Promise<ClaudeHubResult> {
  if (isRunningInTauri()) {
    return invoke<ClaudeHubResult>("generate_claude_hub", { prompt, mode, context: context ?? null });
  }
  throw new Error("Claude AI Hub actions are available only in the desktop app.");
}

export async function createOutlookDraft(draft: EmailDraft): Promise<OutlookDraftResult> {
  if (isRunningInTauri()) {
    return invoke<OutlookDraftResult>("create_outlook_draft", { draft });
  }
  throw new Error("Outlook draft creation is available only in the desktop app.");
}

export async function sendOutlookDraft(draft: EmailDraft): Promise<OutlookDraftResult> {
  if (isRunningInTauri()) {
    return invoke<OutlookDraftResult>("send_outlook_draft", { draft });
  }
  throw new Error("Outlook sending is available only in the desktop app.");
}

export async function fetchOutlookMessageDetails(messageId: string): Promise<OutlookMessageDetailsResult> {
  if (isRunningInTauri()) {
    return invoke<OutlookMessageDetailsResult>("fetch_outlook_message_details", { messageId });
  }
  throw new Error("Outlook message details are available only in the desktop app.");
}

export async function runOutlookMessageAction(request: OutlookMessageActionRequest): Promise<OutlookMessageActionResult> {
  if (isRunningInTauri()) {
    return invoke<OutlookMessageActionResult>("run_outlook_message_action", { request });
  }
  throw new Error("Outlook message actions are available only in the desktop app.");
}

function applyBrowserPreviewRename(state: DashboardState, request: ConfirmationRequest): DashboardState {
  if (!request.currentFilename || !request.proposedFilename || !request.currentPath || !request.proposedPath) return state;
  const renameFile = (file: typeof state.recentFiles[number]) => {
    if (file.currentPath !== request.currentPath) return file;
    return {
      ...file,
      currentName: request.proposedFilename ?? file.currentName,
      currentPath: request.proposedPath ?? file.currentPath,
      suggestedRename: undefined,
      needsRenameReview: false,
      indexedAt: new Date().toISOString()
    };
  };
  const recentFiles = state.recentFiles.map(renameFile);
  return {
    ...state,
    recentFiles,
    renameReviewFiles: state.renameReviewFiles.map(renameFile).filter((file) => file.needsRenameReview),
    suggestedActions: state.suggestedActions.filter((action) => action.fileId == null || recentFiles.some((file) => file.id === action.fileId && file.needsRenameReview)),
    counts: {
      ...state.counts,
      renameReviewFiles: Math.max(0, state.counts.renameReviewFiles - 1)
    },
    lastUpdated: new Date().toISOString()
  };
}
