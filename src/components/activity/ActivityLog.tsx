import { Filter, ShieldCheck } from "lucide-react";
import type { ActivityLogEntry } from "../../types";

interface ActivityLogProps {
  entries: ActivityLogEntry[];
}

export function ActivityLog({ entries }: ActivityLogProps) {
  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Activity Log</h1>
          <p>Every routed command, proposed action, confirmation, and file operation is written to the local audit trail.</p>
        </div>
        <span className="count-pill">{entries.length} entries</span>
      </div>
      <div className="filter-strip">
        <Filter size={16} />
        <span>Filters by agent, department, file, action, date, and confirmation status are backed by SQLite in desktop mode.</span>
      </div>
      <div className="activity-table">
        {entries.map((entry) => (
          <div className="activity-row" key={entry.id}>
            <ShieldCheck size={17} />
            <span>{formatTime(entry.timestamp)}</span>
            <strong>{entry.actingAgent}</strong>
            <span>{entry.actionType}</span>
            <em>{entry.confirmationStatus}</em>
            <small>{entry.result ?? entry.error ?? entry.userCommand}</small>
          </div>
        ))}
        {entries.length === 0 && <p className="empty-state padded">No activity logged yet.</p>}
      </div>
    </div>
  );
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString();
}
