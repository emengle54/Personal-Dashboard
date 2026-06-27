export interface EmailDraft {
  id: string;
  kind: "new" | "reply";
  sourceMessageId?: string;
  to: string;
  subject: string;
  body: string;
  status: "draft" | "ready_to_send" | "draft_saved" | "sent_recorded";
  requiresConfirmation: boolean;
  confirmedByUser: boolean;
  createdAt: string;
}

export interface EmailSummary {
  id: string;
  messageId?: string;
  subject: string;
  participants: string[];
  summary: string;
  source: "outlook_web_manual" | "connector" | "openai" | "anthropic" | "local_fallback";
  receivedAt?: string;
  webLink?: string;
  createdAt: string;
}

export interface EmailFolder {
  id: string;
  name: string;
  path: string;
  totalCount: number;
  unreadCount: number;
  kind?: "inbox" | "sent" | "drafts" | "deleted" | "archive" | "folder";
}

export interface EmailAttachment {
  id: string;
  name: string;
  size: number;
  contentType?: string;
}

export interface EmailConnectorProfile {
  displayName: string;
  email: string;
  lastVerifiedAt: string;
}

export interface EmailMailboxMessage {
  id: string;
  subject: string;
  from: string;
  fromEmail: string;
  to: string[];
  preview: string;
  receivedAt: string;
  isRead: boolean;
  hasAttachments: boolean;
  categories: string[];
  importance?: "low" | "normal" | "high";
  body?: string;
  attachments?: EmailAttachment[];
  folderId?: string;
  webLink?: string;
}

export interface EmailTaskItem {
  id: string;
  messageId: string;
  task: string;
  owner: string;
  due: string;
  priority: "low" | "medium" | "high";
  status: "open" | "waiting" | "done";
}

export interface EmailAgentState {
  mode: "outlook_web" | "connector_pending" | "connector";
  status: "active" | "blocked" | "ready";
  connectorStatus: "not_checked" | "connected" | "unavailable" | "needs_auth";
  connectorProfile?: EmailConnectorProfile;
  outlookUrl: string;
  drafts: EmailDraft[];
  summaries: EmailSummary[];
  folders: EmailFolder[];
  selectedFolderId?: string;
  inbox: EmailMailboxMessage[];
  totalMailboxMessages?: number;
  syncedMailboxMessages?: number;
  canLoadMoreMailbox?: boolean;
  syncSource?: "browser_demo" | "outlook_desktop" | "connector" | "graph";
  lastSyncError?: string;
  selectedMessageId?: string;
  mailboxSearchQuery: string;
  mailboxSearchResults: EmailMailboxMessage[];
  tasks: EmailTaskItem[];
  searchQuery: string;
  searchResults: EmailSummary[];
  lastAction?: string;
}

export interface OutlookMailboxSyncResult {
  profile: EmailConnectorProfile;
  folders: EmailFolder[];
  folderId?: string;
  folderName?: string;
  messages: EmailMailboxMessage[];
  totalCount: number;
  offset: number;
  limit: number;
  source: "browser_demo" | "outlook_desktop" | "connector" | "graph";
}

export interface OutlookDraftResult {
  draftId?: string;
  subject: string;
  result: string;
  webLink?: string;
}

export interface OutlookMessageDetailsResult {
  message: EmailMailboxMessage;
  attachments: EmailAttachment[];
  body: string;
}

export type OutlookMessageAction =
  | "mark_read"
  | "mark_unread"
  | "archive"
  | "delete"
  | "move"
  | "add_category"
  | "clear_categories"
  | "open";

export interface OutlookMessageActionRequest {
  messageId: string;
  action: OutlookMessageAction;
  targetFolderId?: string;
  category?: string;
  confirmed?: boolean;
}

export interface OutlookMessageActionResult {
  messageId: string;
  action: OutlookMessageAction;
  result: string;
  removedFromCurrentView?: boolean;
  isRead?: boolean;
  categories?: string[];
}

export interface GraphConnectionStatus {
  configured: boolean;
  authenticated: boolean;
  tenantId: string;
  clientId: string;
  scopes: string[];
  profile?: EmailConnectorProfile;
  lastError?: string;
  label: string;
}

export interface GraphAuthStartResult {
  authUrl: string;
  redirectUri: string;
  state: string;
  message: string;
}

export interface OpenAiConnectionStatus {
  configured: boolean;
  ready: boolean;
  model: string;
  source: "settings" | "environment" | "missing";
  label: string;
}

export type EmailAiAction = "summary" | "reply";

export interface EmailAiResult {
  action: EmailAiAction;
  messageId: string;
  text: string;
  model: string;
  source: "openai" | "anthropic" | "local_fallback";
}

export interface EmailComposeResult {
  to: string;
  subject: string;
  body: string;
  model: string;
  source: "anthropic" | "local_fallback";
}
