export type TaskStatus = "open" | "doing" | "done";
export type TaskPriority = "low" | "normal" | "high";

export interface TaskItem {
  id: number;
  title: string;
  notes?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string | null;
  source?: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface NoteItem {
  id: number;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LaunchHistoryEntry {
  id: number;
  kind: string;
  label: string;
  target: string;
  launchedAt: string;
}

export interface ProductivitySnapshot {
  tasks: TaskItem[];
  notes: NoteItem[];
  recentLaunches: LaunchHistoryEntry[];
  openTaskCount: number;
}

export interface NewTaskInput {
  title: string;
  notes?: string;
  priority?: TaskPriority;
  dueDate?: string;
  source?: string;
}
