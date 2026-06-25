import { AlertTriangle, CheckCircle2, Clock3, FileText, Inbox, Mail, ShieldCheck, Sparkles, TimerReset } from "lucide-react";
import type { OperationsBucket, OperationsInboxItem, OperationsPriority, OperationsSource } from "../../services/operations/operationsService";
import { labelForBucket, labelForSource } from "../../services/operations/operationsService";

export function SourceIcon({ source }: { source: OperationsSource }) {
  if (source === "email") return <Mail size={17} />;
  if (source === "file") return <FileText size={17} />;
  if (source === "confirmation") return <ShieldCheck size={17} />;
  if (source === "task") return <CheckCircle2 size={17} />;
  if (source === "system") return <AlertTriangle size={17} />;
  return <Sparkles size={17} />;
}

export function BucketPill({ bucket }: { bucket: OperationsBucket }) {
  return <span className={`ops-pill ${bucket}`}>{labelForBucket(bucket)}</span>;
}

export function PriorityPill({ priority }: { priority: OperationsPriority }) {
  return <span className={`ops-priority ${priority}`}>{priority}</span>;
}

export function OperationItemRow({ item, onActivate }: { item: OperationsInboxItem; onActivate: (item: OperationsInboxItem) => void }) {
  return (
    <button type="button" className={`ops-item-row ${item.bucket} ${item.priority}`} onClick={() => onActivate(item)}>
      <span className="ops-item-icon">
        <SourceIcon source={item.source} />
      </span>
      <span className="ops-item-main">
        <strong>{item.title}</strong>
        <span>{item.detail}</span>
      </span>
      <span className="ops-item-meta">
        <BucketPill bucket={item.bucket} />
        <em>{labelForSource(item.source)} · {item.meta}</em>
      </span>
    </button>
  );
}

export const bucketTabs: Array<{ key: OperationsBucket | "all"; label: string; icon: JSX.Element }> = [
  { key: "all", label: "All", icon: <Inbox size={15} /> },
  { key: "risk", label: "Risk", icon: <AlertTriangle size={15} /> },
  { key: "needs_me", label: "Needs Me", icon: <Sparkles size={15} /> },
  { key: "waiting", label: "Waiting", icon: <Clock3 size={15} /> },
  { key: "quick_win", label: "Quick Wins", icon: <TimerReset size={15} /> },
  { key: "fyi", label: "FYI", icon: <FileText size={15} /> }
];
