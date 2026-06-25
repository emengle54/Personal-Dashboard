import type {
  DashboardState,
  EmailMailboxMessage,
  EmailTaskItem,
  FileRecord,
  ProductivitySnapshot,
  ReviewQueueItem,
  ReviewQueueKind,
  SuggestedAction,
  TaskItem
} from "../../types";
import { buildReviewQueue } from "../review/reviewQueue";

export type OperationsBucket = "needs_me" | "waiting" | "risk" | "quick_win" | "fyi";
export type OperationsSource = "confirmation" | "email" | "file" | "task" | "system";
export type OperationsPriority = "critical" | "high" | "medium" | "low";
export type OperationsAction = "open_email" | "open_file" | "open_workspace" | "open_review" | "open_sprint" | "open_health" | "open_settings";

export interface OperationsInboxItem {
  id: string;
  source: OperationsSource;
  bucket: OperationsBucket;
  priority: OperationsPriority;
  title: string;
  detail: string;
  meta: string;
  action: OperationsAction;
  createdAt?: string;
  messageId?: string;
  file?: FileRecord;
  taskId?: number | string;
  reviewKind?: ReviewQueueKind;
  confidence?: number;
}

export interface TodayMetric {
  label: string;
  value: number | string;
  detail: string;
  level: "pass" | "warn" | "fail" | "neutral";
}

export interface DailyBriefLine {
  label: string;
  detail: string;
  level: "pass" | "warn" | "fail" | "neutral";
}

export interface ProjectSignal {
  name: string;
  files: number;
  reviewItems: number;
  latestActivity?: string;
}

export interface OperationsSnapshot {
  generatedAt: string;
  inboxItems: OperationsInboxItem[];
  sprintItems: ReviewQueueItem[];
  todayMetrics: TodayMetric[];
  dailyBrief: DailyBriefLine[];
  projectSignals: ProjectSignal[];
  bucketCounts: Record<OperationsBucket, number>;
  primaryFocus?: OperationsInboxItem;
  reviewTotal: number;
}

interface BuildOperationsSnapshotInput {
  state: DashboardState;
  productivity: ProductivitySnapshot;
  now?: Date;
}

const bucketOrder: OperationsBucket[] = ["risk", "needs_me", "waiting", "quick_win", "fyi"];

export function buildOperationsSnapshot({ state, productivity, now = new Date() }: BuildOperationsSnapshotInput): OperationsSnapshot {
  const sprintItems = buildSprintItems(state);
  const inboxItems = [
    ...buildSystemItems(state, now),
    ...buildConfirmationItems(state),
    ...buildMailboxItems(state.emailAgent.inbox),
    ...buildEmailTaskItems(state.emailAgent.tasks),
    ...buildProductivityTaskItems(productivity.tasks, now),
    ...buildFileReviewItems(sprintItems),
    ...buildSuggestedActionItems(state.suggestedActions, state.recentFiles)
  ].sort(sortInboxItems);

  const bucketCounts = countBuckets(inboxItems);
  const primaryFocus = inboxItems.find((item) => item.bucket === "risk" || item.bucket === "needs_me") ?? inboxItems[0];
  const reviewTotal = sprintItems.length;

  return {
    generatedAt: now.toISOString(),
    inboxItems,
    sprintItems,
    todayMetrics: buildTodayMetrics(state, productivity, bucketCounts, reviewTotal),
    dailyBrief: buildDailyBrief(state, productivity, bucketCounts, reviewTotal, primaryFocus),
    projectSignals: buildProjectSignals(state.recentFiles),
    bucketCounts,
    primaryFocus,
    reviewTotal
  };
}

export function labelForBucket(bucket: OperationsBucket): string {
  if (bucket === "needs_me") return "Needs Me";
  if (bucket === "quick_win") return "Quick Win";
  if (bucket === "fyi") return "FYI";
  return titleCase(bucket);
}

export function labelForSource(source: OperationsSource): string {
  if (source === "confirmation") return "Approval";
  if (source === "email") return "Email";
  if (source === "file") return "File";
  if (source === "task") return "Task";
  return "System";
}

function buildSystemItems(state: DashboardState, now: Date): OperationsInboxItem[] {
  const items: OperationsInboxItem[] = [];
  if (state.emailAgent.lastSyncError) {
    items.push({
      id: "system-outlook-sync-error",
      source: "system",
      bucket: "risk",
      priority: "high",
      title: "Outlook sync needs attention",
      detail: state.emailAgent.lastSyncError,
      meta: "Health",
      action: "open_health",
      createdAt: now.toISOString()
    });
  }

  if (state.emailAgent.connectorStatus === "needs_auth" || state.emailAgent.connectorStatus === "not_checked") {
    items.push({
      id: "system-outlook-not-connected",
      source: "system",
      bucket: "needs_me",
      priority: "medium",
      title: "Connect Outlook context",
      detail: "Sync Outlook to bring live mailbox context into the one-stop dashboard.",
      meta: "Email",
      action: "open_email",
      createdAt: now.toISOString()
    });
  }

  if (state.watchedFolders.length === 0) {
    items.push({
      id: "system-index-folder",
      source: "system",
      bucket: "needs_me",
      priority: "high",
      title: "Index a working folder",
      detail: "The dashboard needs at least one watched folder before file intelligence becomes useful.",
      meta: "Settings",
      action: "open_settings",
      createdAt: now.toISOString()
    });
  }

  return items;
}

function buildConfirmationItems(state: DashboardState): OperationsInboxItem[] {
  const pending = state.activity.filter((entry) => entry.confirmationStatus === "pending");
  if (pending.length === 0 && state.counts.pendingConfirmations === 0) return [];

  if (pending.length === 0) {
    return [
      {
        id: "confirmation-pending-generic",
        source: "confirmation",
        bucket: "needs_me",
        priority: "critical",
        title: `${state.counts.pendingConfirmations} confirmation${state.counts.pendingConfirmations === 1 ? "" : "s"} waiting`,
        detail: "Review pending file or workflow confirmations before the dashboard mutates anything.",
        meta: "Safety gate",
        action: "open_review"
      }
    ];
  }

  return pending.map((entry) => ({
    id: `confirmation-${entry.id}`,
    source: "confirmation",
    bucket: "needs_me",
    priority: "critical",
    title: entry.actionType.replace(/_/g, " "),
    detail: entry.proposedValue ?? entry.result ?? entry.userCommand ?? "Confirmation is waiting for your approval.",
    meta: entry.actingAgent,
    action: "open_review",
    createdAt: entry.timestamp
  }));
}

function buildMailboxItems(messages: EmailMailboxMessage[]): OperationsInboxItem[] {
  return messages.slice(0, 40).map((message) => {
    const bucket = bucketForMessage(message);
    const priority = priorityForMessage(message, bucket);
    return {
      id: `email-${message.id}`,
      source: "email",
      bucket,
      priority,
      title: message.subject || "(No subject)",
      detail: message.preview || `From ${message.from}`,
      meta: `${message.from}${message.isRead ? "" : " | unread"}`,
      action: "open_email",
      createdAt: message.receivedAt,
      messageId: message.id
    };
  });
}

function buildEmailTaskItems(tasks: EmailTaskItem[]): OperationsInboxItem[] {
  return tasks
    .filter((task) => task.status !== "done")
    .map((task) => ({
      id: `email-task-${task.id}`,
      source: "email" as const,
      bucket: task.status === "waiting" ? ("waiting" as const) : ("needs_me" as const),
      priority: task.priority === "high" ? ("high" as const) : task.priority === "medium" ? ("medium" as const) : ("low" as const),
      title: task.task,
      detail: task.due ? `Owner: ${task.owner}. Due: ${task.due}.` : `Owner: ${task.owner}.`,
      meta: "Email task",
      action: "open_email" as const,
      taskId: task.id
    }));
}

function buildProductivityTaskItems(tasks: TaskItem[], now: Date): OperationsInboxItem[] {
  return tasks
    .filter((task) => task.status !== "done")
    .map((task) => {
      const overdue = task.dueDate ? isBeforeDay(task.dueDate, now) : false;
      const dueToday = task.dueDate ? isSameDay(task.dueDate, now) : false;
      const waiting = /\b(waiting|blocked|follow up|follow-up)\b/i.test(`${task.title} ${task.notes ?? ""}`);
      return {
        id: `task-${task.id}`,
        source: "task" as const,
        bucket: overdue ? ("risk" as const) : waiting ? ("waiting" as const) : dueToday || task.priority === "high" ? ("needs_me" as const) : ("quick_win" as const),
        priority: overdue ? ("high" as const) : task.priority === "high" ? ("high" as const) : task.priority === "normal" ? ("medium" as const) : ("low" as const),
        title: task.title,
        detail: task.notes ?? (task.dueDate ? `Due ${task.dueDate}` : "Open workspace task."),
        meta: task.source ?? "Workspace",
        action: "open_workspace" as const,
        createdAt: task.updatedAt,
        taskId: task.id
      };
    });
}

function buildFileReviewItems(items: ReviewQueueItem[]): OperationsInboxItem[] {
  return items.slice(0, 16).map((item) => ({
    id: `file-${item.id}`,
    source: "file",
    bucket: item.priority === "high" ? "needs_me" : "quick_win",
    priority: item.priority === "high" ? "high" : item.priority === "medium" ? "medium" : "low",
    title: item.title,
    detail: item.proposedValue ? `${item.file.currentName} -> ${item.proposedValue}` : item.file.currentName,
    meta: item.kind,
    action: "open_sprint",
    file: item.file,
    reviewKind: item.kind,
    confidence: item.confidence
  }));
}

function buildSuggestedActionItems(actions: SuggestedAction[], files: FileRecord[]): OperationsInboxItem[] {
  return actions.slice(0, 12).map((action) => {
    const file = action.fileId ? files.find((candidate) => candidate.id === action.fileId) : undefined;
    return {
      id: `suggested-${action.id}`,
      source: "file" as const,
      bucket: action.confidence >= 0.8 ? ("quick_win" as const) : ("fyi" as const),
      priority: action.confidence >= 0.8 ? ("medium" as const) : ("low" as const),
      title: action.title,
      detail: action.description,
      meta: `${Math.round(action.confidence * 100)}% confidence`,
      action: file ? ("open_file" as const) : ("open_review" as const),
      file,
      confidence: action.confidence
    };
  });
}

function buildSprintItems(state: DashboardState): ReviewQueueItem[] {
  const queueSpecs: Array<{ kind: ReviewQueueKind; files: FileRecord[] }> = [
    { kind: "rename", files: state.renameReviewFiles },
    { kind: "version", files: state.versionReviewFiles },
    { kind: "cleanup", files: state.recentFiles },
    { kind: "crossFunctional", files: state.crossFunctionalFiles },
    { kind: "aiTagged", files: state.aiTaggedFiles }
  ];
  const seen = new Set<string>();
  const items = queueSpecs.flatMap(({ kind, files }) => buildReviewQueue(files, state.safetySettings, kind));
  return items.filter((item) => {
    const key = `${item.kind}-${item.file.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildTodayMetrics(state: DashboardState, productivity: ProductivitySnapshot, bucketCounts: Record<OperationsBucket, number>, reviewTotal: number): TodayMetric[] {
  return [
    {
      label: "Needs Me",
      value: bucketCounts.needs_me + bucketCounts.risk,
      detail: "Approvals, urgent mail, blocked systems, and due work.",
      level: bucketCounts.risk > 0 ? "fail" : bucketCounts.needs_me > 0 ? "warn" : "pass"
    },
    {
      label: "Unified Inbox",
      value: Object.values(bucketCounts).reduce((sum, count) => sum + count, 0),
      detail: "Cross-work queue spanning email, files, tasks, and system items.",
      level: "neutral"
    },
    {
      label: "Review Sprint",
      value: reviewTotal,
      detail: "File decisions ready for focused review.",
      level: reviewTotal > 0 ? "warn" : "pass"
    },
    {
      label: "Open Tasks",
      value: productivity.openTaskCount,
      detail: `${productivity.recentLaunches.length} recent launch${productivity.recentLaunches.length === 1 ? "" : "es"} in the workspace.`,
      level: productivity.openTaskCount > 0 ? "warn" : "pass"
    },
    {
      label: "Indexed Files",
      value: state.counts.totalFiles,
      detail: `${state.watchedFolders.length} watched folder${state.watchedFolders.length === 1 ? "" : "s"}.`,
      level: state.counts.totalFiles > 0 ? "pass" : "fail"
    }
  ];
}

function buildDailyBrief(
  state: DashboardState,
  productivity: ProductivitySnapshot,
  bucketCounts: Record<OperationsBucket, number>,
  reviewTotal: number,
  primaryFocus?: OperationsInboxItem
): DailyBriefLine[] {
  const lines: DailyBriefLine[] = [
    {
      label: "First move",
      detail: primaryFocus ? `${primaryFocus.title} (${labelForSource(primaryFocus.source)})` : "No urgent item is currently visible.",
      level: primaryFocus?.priority === "critical" || primaryFocus?.bucket === "risk" ? "fail" : primaryFocus ? "warn" : "pass"
    },
    {
      label: "Review pressure",
      detail: reviewTotal > 0 ? `${reviewTotal} file review decision${reviewTotal === 1 ? "" : "s"} available for sprint mode.` : "File review queues are clear.",
      level: reviewTotal > 0 ? "warn" : "pass"
    },
    {
      label: "Mailbox context",
      detail:
        state.emailAgent.inbox.length > 0
          ? `${state.emailAgent.inbox.length} cached message${state.emailAgent.inbox.length === 1 ? "" : "s"} from ${state.emailAgent.syncSource ?? "Outlook"}.`
          : "No cached mailbox messages yet; sync Outlook from the desktop app.",
      level: state.emailAgent.inbox.length > 0 ? "pass" : "warn"
    },
    {
      label: "Workload",
      detail: `${productivity.openTaskCount} open workspace task${productivity.openTaskCount === 1 ? "" : "s"} and ${bucketCounts.waiting} waiting item${bucketCounts.waiting === 1 ? "" : "s"}.`,
      level: bucketCounts.waiting > 0 || productivity.openTaskCount > 0 ? "warn" : "pass"
    },
    {
      label: "Safety",
      detail: state.safetySettings.requireConfirmationForAllMutations
        ? "Mutation actions stay behind explicit confirmation."
        : "Some mutations may not require confirmation; review safety settings.",
      level: state.safetySettings.requireConfirmationForAllMutations ? "pass" : "warn"
    }
  ];
  return lines;
}

function buildProjectSignals(files: FileRecord[]): ProjectSignal[] {
  const map = new Map<string, ProjectSignal>();
  for (const file of files) {
    const name = detectProjectName(file);
    const current = map.get(name) ?? { name, files: 0, reviewItems: 0, latestActivity: undefined };
    current.files += 1;
    if (file.needsRenameReview || file.needsVersionReview || file.isCrossFunctional || file.isAiTagged) current.reviewItems += 1;
    if (!current.latestActivity || new Date(file.modifiedAt).getTime() > new Date(current.latestActivity).getTime()) current.latestActivity = file.modifiedAt;
    map.set(name, current);
  }
  return [...map.values()]
    .sort((a, b) => b.reviewItems - a.reviewItems || b.files - a.files || a.name.localeCompare(b.name))
    .slice(0, 6);
}

function detectProjectName(file: FileRecord): string {
  const text = `${file.currentPath} ${file.currentName}`;
  const known = ["Yuvezzi", "VIZZ", "Medical Organization", "AEMS", "GlobalPV", "USPV", "AI"];
  const match = known.find((candidate) => text.toLowerCase().includes(candidate.toLowerCase()));
  if (match) return match === "VIZZ" ? "VIZZ PI" : match;

  const parts = file.currentPath.split(/[\\/]+/).filter(Boolean);
  const desktopIndex = parts.findIndex((part) => part.toLowerCase() === "desktop");
  const folder = desktopIndex >= 0 ? parts[desktopIndex + 1] : parts[parts.length - 2];
  return folder || file.detectedDepartment || "Unassigned";
}

function bucketForMessage(message: EmailMailboxMessage): OperationsBucket {
  const content = `${message.subject} ${message.preview} ${message.categories.join(" ")}`.toLowerCase();
  if (/\b(error|failed|blocked|security|password|overdue|urgent|asap|action required)\b/.test(content) || message.importance === "high") return "risk";
  if (/\b(please|review|approve|confirm|respond|provide|send|due|deadline|follow up|follow-up)\b/.test(content)) return "needs_me";
  if (message.categories.some((category) => /newsletter|event|promotion|calendar/i.test(category)) || /newsletter|webinar|summit|unsubscribe/.test(content)) return "fyi";
  if (!message.isRead) return "needs_me";
  if (message.hasAttachments) return "quick_win";
  return "fyi";
}

function priorityForMessage(message: EmailMailboxMessage, bucket: OperationsBucket): OperationsPriority {
  if (bucket === "risk") return "high";
  if (message.importance === "high" || (!message.isRead && bucket === "needs_me")) return "high";
  if (bucket === "needs_me") return "medium";
  if (bucket === "quick_win") return "medium";
  return "low";
}

function sortInboxItems(a: OperationsInboxItem, b: OperationsInboxItem): number {
  return priorityScore(b.priority) - priorityScore(a.priority) || bucketOrder.indexOf(a.bucket) - bucketOrder.indexOf(b.bucket) || dateScore(b.createdAt) - dateScore(a.createdAt);
}

function priorityScore(priority: OperationsPriority): number {
  if (priority === "critical") return 4;
  if (priority === "high") return 3;
  if (priority === "medium") return 2;
  return 1;
}

function countBuckets(items: OperationsInboxItem[]): Record<OperationsBucket, number> {
  return {
    needs_me: items.filter((item) => item.bucket === "needs_me").length,
    waiting: items.filter((item) => item.bucket === "waiting").length,
    risk: items.filter((item) => item.bucket === "risk").length,
    quick_win: items.filter((item) => item.bucket === "quick_win").length,
    fyi: items.filter((item) => item.bucket === "fyi").length
  };
}

function dateScore(value?: string): number {
  return value ? new Date(value).getTime() || 0 : 0;
}

function isBeforeDay(value: string, now: Date): boolean {
  const date = parseDateLike(value);
  if (Number.isNaN(date.getTime())) return false;
  return date.toDateString() !== now.toDateString() && date.getTime() < startOfDay(now).getTime();
}

function isSameDay(value: string, now: Date): boolean {
  const date = parseDateLike(value);
  return !Number.isNaN(date.getTime()) && date.toDateString() === now.toDateString();
}

function parseDateLike(value: string): Date {
  const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateOnly) return new Date(value);
  return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function titleCase(value: string): string {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
