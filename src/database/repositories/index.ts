import type { ActivityLogEntry, DashboardState, FilePreview, FileRecord, SearchResult } from "../../types";

export interface DashboardRepository {
  getDashboardState(): Promise<DashboardState>;
  searchFiles(query: string): Promise<SearchResult>;
  previewFile(fileId: number): Promise<FilePreview>;
  getActivityLog(): Promise<ActivityLogEntry[]>;
  getFile(fileId: number): Promise<FileRecord>;
}

export interface FileMutationRepository {
  indexFolder(path: string): Promise<DashboardState>;
  proposeRename(fileId: number): Promise<unknown>;
  resolveConfirmation(actionLogId: number, confirmed: boolean): Promise<DashboardState>;
}
