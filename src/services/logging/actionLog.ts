import type { ActivityLogEntry } from "../../types";

export function createLocalLogEntry(partial: Omit<ActivityLogEntry, "id" | "timestamp" | "confirmationStatus"> & Partial<Pick<ActivityLogEntry, "confirmationStatus">>): ActivityLogEntry {
  return {
    id: Date.now(),
    timestamp: new Date().toISOString(),
    confirmationStatus: partial.confirmationStatus ?? "not_required",
    ...partial
  };
}
