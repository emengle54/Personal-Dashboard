export interface WatchedFolder {
  path: string;
  status: "active" | "paused" | "error";
  lastEventAt?: string;
}

export interface FileWatcherEvent {
  path: string;
  eventType: "created" | "modified" | "renamed" | "deleted";
  observedAt: string;
}
