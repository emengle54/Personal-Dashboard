import { invoke } from "@tauri-apps/api/core";
import { isRunningInTauri } from "./tauriClient";
import { normalizeUrl } from "../services/launcher/launchCatalog";
import type {
  LaunchResult,
  LaunchTarget,
  NewTaskInput,
  NoteItem,
  ProductivitySnapshot,
  TaskItem,
  TaskStatus
} from "../types";

const TASKS_KEY = "master-agent-dashboard.tasks.v1";
const NOTES_KEY = "master-agent-dashboard.notes.v1";
const LAUNCH_KEY = "master-agent-dashboard.launchHistory.v1";

// --------------------------------------------------------------------------
// Browser fallback store (localStorage). The desktop app uses SQLite instead.
// --------------------------------------------------------------------------
function readStore<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // best-effort cache only
  }
}

function browserSnapshot(): ProductivitySnapshot {
  const tasks = readStore<TaskItem[]>(TASKS_KEY, []);
  const notes = readStore<NoteItem[]>(NOTES_KEY, []);
  const recentLaunches = readStore<ProductivitySnapshot["recentLaunches"]>(LAUNCH_KEY, []);
  return {
    tasks: sortTasks(tasks),
    notes: sortNotes(notes),
    recentLaunches: recentLaunches.slice(0, 12),
    openTaskCount: tasks.filter((task) => task.status !== "done").length
  };
}

const priorityRank: Record<string, number> = { high: 0, normal: 1, low: 2 };

function sortTasks(tasks: TaskItem[]): TaskItem[] {
  return [...tasks].sort((a, b) => {
    const doneDiff = Number(a.status === "done") - Number(b.status === "done");
    if (doneDiff !== 0) return doneDiff;
    const prio = (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1);
    if (prio !== 0) return prio;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function sortNotes(notes: NoteItem[]): NoteItem[] {
  return [...notes].sort((a, b) => {
    const pin = Number(b.pinned) - Number(a.pinned);
    if (pin !== 0) return pin;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

// --------------------------------------------------------------------------
// Productivity: tasks + notes
// --------------------------------------------------------------------------
export async function getProductivitySnapshot(): Promise<ProductivitySnapshot> {
  if (isRunningInTauri()) return invoke<ProductivitySnapshot>("get_productivity_snapshot");
  return browserSnapshot();
}

export async function createTask(input: NewTaskInput): Promise<ProductivitySnapshot> {
  if (isRunningInTauri()) {
    return invoke<ProductivitySnapshot>("create_task", {
      title: input.title,
      notes: input.notes ?? null,
      priority: input.priority ?? "normal",
      dueDate: input.dueDate ?? null,
      source: input.source ?? null
    });
  }
  const tasks = readStore<TaskItem[]>(TASKS_KEY, []);
  const stamp = new Date().toISOString();
  tasks.push({
    id: Date.now(),
    title: input.title,
    notes: input.notes ?? null,
    status: "open",
    priority: input.priority ?? "normal",
    dueDate: input.dueDate ?? null,
    source: input.source ?? null,
    createdAt: stamp,
    updatedAt: stamp,
    completedAt: null
  });
  writeStore(TASKS_KEY, tasks);
  return browserSnapshot();
}

export async function setTaskStatus(id: number, status: TaskStatus): Promise<ProductivitySnapshot> {
  if (isRunningInTauri()) return invoke<ProductivitySnapshot>("set_task_status", { id, status });
  const tasks = readStore<TaskItem[]>(TASKS_KEY, []).map((task) =>
    task.id === id
      ? { ...task, status, completedAt: status === "done" ? new Date().toISOString() : null, updatedAt: new Date().toISOString() }
      : task
  );
  writeStore(TASKS_KEY, tasks);
  return browserSnapshot();
}

export async function deleteTask(id: number): Promise<ProductivitySnapshot> {
  if (isRunningInTauri()) return invoke<ProductivitySnapshot>("delete_task", { id });
  writeStore(TASKS_KEY, readStore<TaskItem[]>(TASKS_KEY, []).filter((task) => task.id !== id));
  return browserSnapshot();
}

export async function createNote(title: string, body: string): Promise<ProductivitySnapshot> {
  if (isRunningInTauri()) return invoke<ProductivitySnapshot>("create_note", { title, body });
  const notes = readStore<NoteItem[]>(NOTES_KEY, []);
  const stamp = new Date().toISOString();
  const resolvedTitle = title.trim() || body.split("\n")[0]?.slice(0, 60) || "Untitled note";
  notes.push({ id: Date.now(), title: resolvedTitle, body, pinned: false, createdAt: stamp, updatedAt: stamp });
  writeStore(NOTES_KEY, notes);
  return browserSnapshot();
}

export async function updateNote(
  id: number,
  updates: { title?: string; body?: string; pinned?: boolean }
): Promise<ProductivitySnapshot> {
  if (isRunningInTauri()) {
    return invoke<ProductivitySnapshot>("update_note", {
      id,
      title: updates.title ?? null,
      body: updates.body ?? null,
      pinned: updates.pinned ?? null
    });
  }
  const notes = readStore<NoteItem[]>(NOTES_KEY, []).map((note) =>
    note.id === id ? { ...note, ...updates, updatedAt: new Date().toISOString() } : note
  );
  writeStore(NOTES_KEY, notes);
  return browserSnapshot();
}

export async function deleteNote(id: number): Promise<ProductivitySnapshot> {
  if (isRunningInTauri()) return invoke<ProductivitySnapshot>("delete_note", { id });
  writeStore(NOTES_KEY, readStore<NoteItem[]>(NOTES_KEY, []).filter((note) => note.id !== id));
  return browserSnapshot();
}

// --------------------------------------------------------------------------
// Launcher
// --------------------------------------------------------------------------
export async function launchTarget(target: LaunchTarget): Promise<LaunchResult> {
  return launchRaw({ label: target.label, kind: target.kind, target: target.target, arg: target.arg });
}

export async function launchUrl(label: string, url: string): Promise<LaunchResult> {
  return launchRaw({ label, kind: "url", target: normalizeUrl(url) });
}

export async function launchRaw(opts: {
  label: string;
  kind: string;
  target: string;
  arg?: string;
}): Promise<LaunchResult> {
  if (isRunningInTauri()) {
    return invoke<LaunchResult>("launch_target", {
      label: opts.label,
      kind: opts.kind,
      target: opts.target,
      arg: opts.arg ?? null
    });
  }

  // Browser fallback: URLs/AI/search can open in a new tab; native apps cannot.
  const webKinds = new Set(["url", "ai", "search"]);
  if (webKinds.has(opts.kind)) {
    const url = opts.arg ?? opts.target;
    if (typeof window !== "undefined") window.open(url, "_blank", "noopener");
    recordBrowserLaunch(opts.kind, opts.label, url);
    return { ok: true, kind: opts.kind, label: opts.label, target: url, message: `Opened ${opts.label} in a new tab.` };
  }
  return {
    ok: false,
    kind: opts.kind,
    label: opts.label,
    target: opts.target,
    message: `${opts.label} launches from the desktop app. The browser preview can only open web links.`
  };
}

function recordBrowserLaunch(kind: string, label: string, target: string): void {
  const history = readStore<ProductivitySnapshot["recentLaunches"]>(LAUNCH_KEY, []);
  history.unshift({ id: Date.now(), kind, label, target, launchedAt: new Date().toISOString() });
  writeStore(LAUNCH_KEY, history.slice(0, 30));
}
