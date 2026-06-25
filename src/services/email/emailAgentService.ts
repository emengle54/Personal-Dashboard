import type {
  EmailAgentState,
  EmailConnectorProfile,
  EmailDraft,
  EmailFolder,
  EmailMailboxMessage,
  EmailSummary,
  EmailTaskItem,
  OutlookMessageActionResult,
  OutlookMessageDetailsResult
} from "../../types";

export const OUTLOOK_WEB_URL = "https://outlook.cloud.microsoft/mail/";

const VERIFIED_CONNECTOR_MESSAGES: EmailMailboxMessage[] = [
  {
    id: "connector-message-sirna-trials",
    subject: "Download now: What 150+ siRNA trials reveal about what's next",
    from: "Fierce Biotech",
    fromEmail: "whitepapers@go.fiercelifesciences.com",
    to: ["ethan@lenz-tx.com"],
    preview:
      "A Fierce Biotech resource highlights delivery platforms, therapeutic use cases, learnings from siRNA clinical trials, and global regulatory considerations.",
    receivedAt: "2026-05-26T17:42:21Z",
    isRead: false,
    hasAttachments: false,
    categories: ["newsletter", "research"],
    webLink: "https://outlook.office365.com/mail/"
  },
  {
    id: "connector-message-emarketing-summit",
    subject: "Interested or planning to attend this June? Save 22% before EOD Friday",
    from: "2026 BioPharma eMarketing Summit",
    fromEmail: "info@uberevents.io",
    to: ["ethan@lenz-tx.com"],
    preview:
      "A conference promotion for the 2026 BioPharma eMarketing Summit, including registration discount timing, group pack offers, and speaker highlights.",
    receivedAt: "2026-05-26T17:41:42Z",
    isRead: false,
    hasAttachments: false,
    categories: ["event", "newsletter"],
    webLink: "https://outlook.office365.com/mail/"
  },
  {
    id: "connector-message-linker",
    subject: "Accepted: linker.exe Download",
    from: "Chris Chung",
    fromEmail: "chris@lenz-tx.com",
    to: ["ethan@lenz-tx.com"],
    preview: "Calendar response accepted for linker.exe Download.",
    receivedAt: "2026-05-26T16:54:39Z",
    isRead: false,
    hasAttachments: false,
    categories: ["calendar"],
    webLink: "https://outlook.office365.com/mail/"
  }
];

interface OutlookSyncOptions {
  append?: boolean;
  offset?: number;
  limit?: number;
  profile?: EmailConnectorProfile;
  folders?: EmailFolder[];
  folderId?: string;
  totalCount?: number;
  source?: EmailAgentState["syncSource"];
}

export function createInitialEmailAgentState(): EmailAgentState {
  const now = new Date().toISOString();
  return {
    mode: "connector_pending",
    status: "ready",
    connectorStatus: "not_checked",
    connectorProfile: undefined,
    outlookUrl: OUTLOOK_WEB_URL,
    drafts: [
      {
        id: "test-email-draft",
        kind: "new",
        to: "",
        subject: "Test",
        body: "Test",
        status: "draft",
        requiresConfirmation: true,
        confirmedByUser: false,
        createdAt: now
      }
    ],
    summaries: [],
    folders: [],
    selectedFolderId: undefined,
    inbox: [],
    totalMailboxMessages: undefined,
    syncedMailboxMessages: 0,
    canLoadMoreMailbox: false,
    syncSource: undefined,
    lastSyncError: undefined,
    mailboxSearchQuery: "",
    mailboxSearchResults: [],
    tasks: [],
    searchQuery: "",
    searchResults: [],
    lastAction: "Sync Outlook to load live mailbox context into the dashboard."
  };
}

export function syncOutlookConnector(
  state: EmailAgentState,
  messages: EmailMailboxMessage[] = VERIFIED_CONNECTOR_MESSAGES,
  options: OutlookSyncOptions = {}
): EmailAgentState {
  const incomingIds = new Set(messages.map((message) => message.id));
  const merged = options.append
    ? mergeMailboxMessages(state.inbox, messages)
    : mergeMailboxMessages(state.inbox, messages).filter((message) => incomingIds.has(message.id));
  const inbox = [...merged].sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime());
  const selectedMessageId = state.selectedMessageId && inbox.some((message) => message.id === state.selectedMessageId) ? state.selectedMessageId : inbox[0]?.id;
  const totalMailboxMessages = options.totalCount ?? inbox.length;
  const syncedMailboxMessages = inbox.length;
  return {
    ...state,
    mode: "connector",
    status: "ready",
    connectorStatus: "connected",
    connectorProfile: options.profile ?? {
      displayName: state.connectorProfile?.displayName ?? "Ethan Mengle",
      email: state.connectorProfile?.email ?? "ethan@lenz-tx.com",
      lastVerifiedAt: new Date().toISOString()
    },
    folders: options.folders ?? state.folders,
    selectedFolderId: options.folderId ?? state.selectedFolderId,
    inbox,
    mailboxSearchResults: searchMessages(inbox, state.mailboxSearchQuery),
    selectedMessageId,
    totalMailboxMessages,
    syncedMailboxMessages,
    canLoadMoreMailbox: syncedMailboxMessages < totalMailboxMessages,
    syncSource: options.source ?? "browser_demo",
    lastSyncError: undefined,
    lastAction: `Synced ${syncedMailboxMessages} of ${totalMailboxMessages} Outlook message${totalMailboxMessages === 1 ? "" : "s"} into the dashboard.`
  };
}

export function markOutlookSyncFailed(state: EmailAgentState, error: string): EmailAgentState {
  return {
    ...state,
    status: "blocked",
    connectorStatus: "unavailable",
    lastSyncError: error,
    lastAction: `Outlook sync failed: ${error}`
  };
}

export function searchOutlookMailbox(state: EmailAgentState, query: string): EmailAgentState {
  const results = searchMessages(state.inbox, query);
  return {
    ...state,
    mailboxSearchQuery: query,
    mailboxSearchResults: results,
    selectedMessageId: results[0]?.id ?? state.selectedMessageId,
    lastAction: query.trim() ? `Searched Outlook connector mailbox for "${query}".` : "Showing synced Outlook connector inbox."
  };
}

export function selectOutlookMessage(state: EmailAgentState, messageId: string): EmailAgentState {
  if (!state.inbox.some((message) => message.id === messageId)) return state;
  return {
    ...state,
    selectedMessageId: messageId,
    lastAction: "Selected an Outlook connector message for summary or reply drafting."
  };
}

export function summarizeOutlookMessage(state: EmailAgentState, messageId: string): EmailAgentState {
  const message = state.inbox.find((candidate) => candidate.id === messageId);
  if (!message) return { ...state, lastAction: "No Outlook connector message was selected to summarize." };

  const summary = buildSummary(message);
  const tasks = mergeTasks(state.tasks, extractTasks(message));
  const summaries = [summary, ...state.summaries.filter((candidate) => candidate.messageId !== message.id)];
  return {
    ...state,
    summaries,
    searchResults: searchEmailSummaries({ ...state, summaries }, state.searchQuery).searchResults,
    tasks,
    selectedMessageId: message.id,
    lastAction: `Summarized "${message.subject}" and added it to dashboard search.`
  };
}

export function prepareReplyDraft(state: EmailAgentState, messageId: string): EmailAgentState {
  const message = state.inbox.find((candidate) => candidate.id === messageId);
  if (!message) return { ...state, lastAction: "No Outlook connector message was selected for reply drafting." };

  const draft: EmailDraft = {
    id: `reply-${message.id}`,
    kind: "reply",
    sourceMessageId: message.id,
    to: message.fromEmail,
    subject: message.subject.toLowerCase().startsWith("re:") ? message.subject : `Re: ${message.subject}`,
    body: buildReplyBody(message),
    status: "draft",
    requiresConfirmation: true,
    confirmedByUser: false,
    createdAt: new Date().toISOString()
  };

  return {
    ...state,
    drafts: [draft, ...state.drafts.filter((candidate) => candidate.id !== draft.id)],
    selectedMessageId: message.id,
    lastAction: `Prepared a reply draft for "${message.subject}". Confirm before sending.`
  };
}

export function upsertTestDraft(state: EmailAgentState, updates: Partial<Pick<EmailDraft, "to" | "subject" | "body" | "confirmedByUser">>): EmailAgentState {
  const drafts = state.drafts.map((draft) => {
    if (draft.id !== "test-email-draft") return draft;
    const next = { ...draft, ...updates };
    const status: EmailDraft["status"] = next.confirmedByUser && next.to.trim() ? "ready_to_send" : "draft";
    return {
      ...next,
      status
    };
  });
  return { ...state, drafts, lastAction: "Updated confirmed-send test draft." };
}

export function updateDraft(
  state: EmailAgentState,
  draftId: string,
  updates: Partial<Pick<EmailDraft, "to" | "subject" | "body" | "confirmedByUser">>
): EmailAgentState {
  return {
    ...state,
    drafts: state.drafts.map((draft) => {
      if (draft.id !== draftId) return draft;
      const next = { ...draft, ...updates };
      const status: EmailDraft["status"] = next.confirmedByUser && next.to.trim() ? "ready_to_send" : "draft";
      return { ...next, status };
    }),
    lastAction: "Updated email draft."
  };
}

export function updateDraftConfirmation(state: EmailAgentState, draftId: string, confirmedByUser: boolean): EmailAgentState {
  return {
    ...state,
    drafts: state.drafts.map((draft) => {
      if (draft.id !== draftId) return draft;
      const status: EmailDraft["status"] = confirmedByUser && draft.to.trim() ? "ready_to_send" : "draft";
      return { ...draft, confirmedByUser, status };
    }),
    lastAction: confirmedByUser ? "Draft is confirmed and ready for Outlook handoff." : "Draft confirmation was cleared."
  };
}

export function markDraftSaved(state: EmailAgentState, draftId: string, result: string): EmailAgentState {
  return {
    ...state,
    drafts: state.drafts.map((draft) => (draft.id === draftId ? { ...draft, status: "draft_saved" } : draft)),
    lastAction: result
  };
}

export function applyOutlookMessageDetails(state: EmailAgentState, details: OutlookMessageDetailsResult): EmailAgentState {
  const message = { ...details.message, body: details.body, attachments: details.attachments };
  return {
    ...state,
    inbox: state.inbox.map((candidate) => (candidate.id === message.id ? { ...candidate, ...message } : candidate)),
    mailboxSearchResults: state.mailboxSearchResults.map((candidate) => (candidate.id === message.id ? { ...candidate, ...message } : candidate)),
    selectedMessageId: message.id,
    lastAction: `Loaded full Outlook message details for "${message.subject}".`
  };
}

export function applyOutlookMessageAction(state: EmailAgentState, action: OutlookMessageActionResult): EmailAgentState {
  const patchMessage = (message: EmailMailboxMessage): EmailMailboxMessage => {
    if (message.id !== action.messageId) return message;
    return {
      ...message,
      isRead: action.isRead ?? message.isRead,
      categories: action.categories ?? message.categories
    };
  };
  const filterVisible = (message: EmailMailboxMessage): boolean => !(action.removedFromCurrentView && message.id === action.messageId);
  const inbox = state.inbox.map(patchMessage).filter(filterVisible);
  const mailboxSearchResults = searchMessages(inbox, state.mailboxSearchQuery);
  return {
    ...state,
    inbox,
    mailboxSearchResults,
    selectedMessageId: state.selectedMessageId === action.messageId && action.removedFromCurrentView ? mailboxSearchResults[0]?.id : state.selectedMessageId,
    syncedMailboxMessages: action.removedFromCurrentView ? Math.max(0, (state.syncedMailboxMessages ?? inbox.length + 1) - 1) : state.syncedMailboxMessages,
    lastAction: action.result
  };
}

export function markDraftSent(state: EmailAgentState, draftId: string, result: string): EmailAgentState {
  const draft = state.drafts.find((candidate) => candidate.id === draftId);
  const summary: EmailSummary | undefined = draft
    ? {
        id: `summary-${Date.now()}`,
        subject: draft.subject,
        participants: [draft.to].filter(Boolean),
        summary: summarizeDraftForHistory(draft, "Sent through Outlook desktop"),
        source: "connector",
        createdAt: new Date().toISOString()
      }
    : undefined;
  return {
    ...state,
    drafts: state.drafts.map((candidate) => (candidate.id === draftId ? { ...candidate, status: "sent_recorded" } : candidate)),
    summaries: summary ? [summary, ...state.summaries] : state.summaries,
    searchResults: summary ? searchEmailSummaries({ ...state, summaries: [summary, ...state.summaries] }, state.searchQuery).searchResults : state.searchResults,
    lastAction: result
  };
}

export function recordSentTestEmail(state: EmailAgentState): EmailAgentState {
  const draft = state.drafts.find((candidate) => candidate.id === "test-email-draft");
  if (!draft) return state;
  const summary: EmailSummary = {
    id: `summary-${Date.now()}`,
    subject: draft.subject,
    participants: [draft.to].filter(Boolean),
    summary: summarizeDraftForHistory(draft, "Recorded a confirmed Outlook send"),
    source: state.mode === "connector" ? "connector" : "outlook_web_manual",
    createdAt: new Date().toISOString()
  };
  return {
    ...state,
    drafts: state.drafts.map((candidate) => (candidate.id === draft.id ? { ...candidate, status: "sent_recorded" } : candidate)),
    summaries: [summary, ...state.summaries],
    searchResults: [summary, ...state.searchResults],
    lastAction: "Recorded the confirmed send summary on the dashboard."
  };
}

export function searchEmailSummaries(state: EmailAgentState, query: string): EmailAgentState {
  const normalized = query.trim().toLowerCase();
  const searchResults = normalized
    ? state.summaries.filter((summary) =>
        [summary.subject, summary.summary, summary.participants.join(" "), summary.source].join(" ").toLowerCase().includes(normalized)
      )
    : state.summaries;
  return {
    ...state,
    searchQuery: query,
    searchResults,
    lastAction: normalized ? `Searched email summaries for "${query}".` : "Showing all email summaries."
  };
}

export function buildOutlookComposeUrl(draft?: EmailDraft): string {
  if (!draft) return OUTLOOK_WEB_URL;
  const params = new URLSearchParams();
  if (draft.to) params.set("to", draft.to);
  if (draft.subject) params.set("subject", draft.subject);
  if (draft.body) params.set("body", draft.body);
  return `https://outlook.office365.com/mail/deeplink/compose?${params.toString()}`;
}

function searchMessages(messages: EmailMailboxMessage[], query: string): EmailMailboxMessage[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return messages;
  return messages.filter((message) =>
    [
      message.subject,
      message.from,
      message.fromEmail,
      message.to.join(" "),
      message.preview,
      message.body ?? "",
      message.categories.join(" "),
      (message.attachments ?? []).map((attachment) => attachment.name).join(" ")
    ]
      .join(" ")
      .toLowerCase()
      .includes(normalized)
  );
}

function mergeMailboxMessages(existing: EmailMailboxMessage[], incoming: EmailMailboxMessage[]): EmailMailboxMessage[] {
  const byId = new Map<string, EmailMailboxMessage>();
  for (const message of existing) byId.set(message.id, message);
  for (const message of incoming) {
    const previous = byId.get(message.id);
    byId.set(message.id, previous ? mergeMailboxMessage(previous, message) : message);
  }
  return Array.from(byId.values());
}

function mergeMailboxMessage(previous: EmailMailboxMessage, incoming: EmailMailboxMessage): EmailMailboxMessage {
  return {
    ...previous,
    ...incoming,
    body: incoming.body ?? previous.body,
    attachments: incoming.attachments ?? previous.attachments
  };
}

function buildSummary(message: EmailMailboxMessage): EmailSummary {
  return {
    id: `summary-${message.id}`,
    messageId: message.id,
    subject: message.subject,
    participants: [message.from, ...message.to],
    summary: buildPlainLanguageSummary(message),
    source: "connector",
    receivedAt: message.receivedAt,
    webLink: message.webLink,
    createdAt: new Date().toISOString()
  };
}

function extractTasks(message: EmailMailboxMessage): EmailTaskItem[] {
  const normalized = `${message.subject} ${message.preview}`.toLowerCase();
  if (normalized.includes("accepted:")) {
    return [
      {
        id: `task-${message.id}-verify`,
        messageId: message.id,
        task: "Confirm whether the accepted calendar item needs any follow-up.",
        owner: "Ethan",
        due: "Review when convenient",
        priority: "low",
        status: "waiting"
      }
    ];
  }

  if (normalized.includes("register") || normalized.includes("attend") || normalized.includes("save")) {
    return [
      {
        id: `task-${message.id}-decide`,
        messageId: message.id,
        task: "Decide whether the event or offer is relevant before the deadline mentioned in the email.",
        owner: "Ethan",
        due: "Before the sender's stated deadline",
        priority: "medium",
        status: "open"
      }
    ];
  }

  if (normalized.includes("download") || normalized.includes("guide") || normalized.includes("resource")) {
    return [
      {
        id: `task-${message.id}-resource`,
        messageId: message.id,
        task: "Review the resource only if it supports current RNA or clinical-strategy work.",
        owner: "Ethan",
        due: "Optional",
        priority: "low",
        status: "open"
      }
    ];
  }

  return [];
}

function mergeTasks(existing: EmailTaskItem[], next: EmailTaskItem[]): EmailTaskItem[] {
  const nextIds = new Set(next.map((task) => task.id));
  return [...next, ...existing.filter((task) => !nextIds.has(task.id))];
}

function buildReplyBody(message: EmailMailboxMessage): string {
  const senderName = message.from.split(/\s+/)[0] || "there";
  const subject = cleanSubject(message.subject);
  const content = cleanEmailBody(message.body ?? message.preview);
  const actionLine = content.length > 0 ? splitReadableSentences(content).slice(0, 1).join(" ") : message.preview;

  if (message.categories.includes("newsletter") || message.categories.includes("event")) {
    return `Hi ${senderName},\n\nThanks for sending this over. I will review the details about ${subject} and follow up if it is relevant to our current work.\n\nBest,\nEthan`;
  }
  return `Hi ${senderName},\n\nThanks for the note on ${subject}. I saw the key point: ${actionLine || "I will review the thread and follow up with any next steps."}\n\nBest,\nEthan`;
}

function buildPlainLanguageSummary(message: EmailMailboxMessage): string {
  const subject = cleanSubject(message.subject);
  const cleanedBody = cleanEmailBody(message.body ?? message.preview);
  const fields = extractSummaryFields(cleanedBody);
  const lead = `${message.from} sent an email about ${subject}.`;

  if (fields.title || fields.reference || fields.version || fields.unit || fields.issuer) {
    const details = [
      fields.title ? `document "${fields.title}"` : undefined,
      fields.reference ? `reference ${fields.reference}` : undefined,
      fields.version ? `version ${fields.version}` : undefined,
      fields.unit ? `unit ${fields.unit}` : undefined,
      fields.issuer ? `issuer ${fields.issuer}` : undefined
    ].filter(Boolean);
    const ask = findAskSentence(cleanedBody) ?? "It asks for review or follow-up.";
    return truncateSummary(`${lead} ${ask} Key details: ${details.join(", ")}.`);
  }

  const sentences = splitReadableSentences(cleanedBody);
  if (sentences.length === 0) return truncateSummary(`${lead} ${message.preview}`);
  return truncateSummary(`${lead} ${sentences.slice(0, 2).join(" ")}`);
}

function summarizeDraftForHistory(draft: EmailDraft, action: string): string {
  const cleaned = cleanEmailBody(draft.body);
  const sentences = splitReadableSentences(cleaned);
  const bodySummary = sentences.length > 0 ? sentences.slice(0, 2).join(" ") : "No body text was recorded.";
  return truncateSummary(`${action} to ${draft.to || "the selected recipient"} about ${cleanSubject(draft.subject)}. ${bodySummary}`);
}

function cleanSubject(subject: string): string {
  return subject
    .replace(/^(re|fw|fwd):\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanEmailBody(value: string): string {
  return value
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^https?:\/\//i.test(line))
    .filter((line) => !/^<https?:\/\//i.test(line))
    .filter((line) => !/^click link to access/i.test(line))
    .filter((line) => !/^you don't often get email/i.test(line))
    .filter((line) => !/^learn why this is important/i.test(line))
    .filter((line) => !/^from:/i.test(line))
    .filter((line) => !/^sent:/i.test(line))
    .filter((line) => !/^to:/i.test(line))
    .filter((line) => !/^subject:/i.test(line))
    .join(" ")
    .replace(/<https?:\/\/[^>]+>/gi, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\[[A-Z_]+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSummaryFields(value: string): Record<string, string | undefined> {
  const fields: Record<string, string | undefined> = {};
  const patterns: Array<[keyof typeof fields, RegExp]> = [
    ["title", /\bTitle:\s*([^:]+?)(?=\s+(?:Reference|Version|Unit|Issuer|Application date):|$)/i],
    ["reference", /\bReference:\s*([^:]+?)(?=\s+(?:Title|Version|Unit|Issuer|Application date):|$)/i],
    ["version", /\bVersion:\s*([^:]+?)(?=\s+(?:Title|Reference|Unit|Issuer|Application date):|$)/i],
    ["unit", /\bUnit:\s*([^:]+?)(?=\s+(?:Title|Reference|Version|Issuer|Application date):|$)/i],
    ["issuer", /\bIssuer:\s*([^:]+?)(?=\s+(?:Title|Reference|Version|Unit|Application date):|$)/i]
  ];

  for (const [key, pattern] of patterns) {
    const match = value.match(pattern);
    if (match?.[1]) fields[key] = sentenceCase(cleanField(match[1]));
  }
  return fields;
}

function findAskSentence(value: string): string | undefined {
  const sentence = splitReadableSentences(value).find((candidate) => /\b(please|review|approve|respond|confirm|send|provide|join|attend)\b/i.test(candidate));
  return sentence ? ensureSentence(sentenceCase(sentence)) : undefined;
}

function splitReadableSentences(value: string): string[] {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  return normalized
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0)
    .filter((sentence) => sentence.length < 360)
    .filter((sentence) => !/@safe|safelinks|outlook|aka\.ms/i.test(sentence))
    .map((sentence) => ensureSentence(sentenceCase(sentence)));
}

function cleanField(value: string): string {
  return value.replace(/[.;,]+$/g, "").replace(/\s+/g, " ").trim();
}

function sentenceCase(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`;
}

function ensureSentence(value: string): string {
  return /[.!?]$/.test(value) ? value : `${value}.`;
}

function truncateSummary(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > 420 ? `${normalized.slice(0, 417).trim()}...` : normalized;
}
