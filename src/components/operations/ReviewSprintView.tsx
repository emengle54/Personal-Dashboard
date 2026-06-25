import { ArchiveRestore, ArrowRight, BrainCircuit, FileClock, FilePenLine, GitCompare, ShieldCheck, SkipForward } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { buildOperationsSnapshot } from "../../services/operations/operationsService";
import type { DashboardState, FileRecord, ProductivitySnapshot, ReviewQueueItem, ReviewQueueKind } from "../../types";

interface ReviewSprintViewProps {
  state: DashboardState;
  productivity: ProductivitySnapshot;
  selectedFile?: FileRecord;
  onSelectFile: (file: FileRecord) => void;
  onProposeRename: (file: FileRecord) => Promise<void>;
  onProposeArchive: (file: FileRecord) => Promise<void>;
}

const sprintTabs: Array<{ key: ReviewQueueKind | "all"; label: string; icon: JSX.Element }> = [
  { key: "all", label: "All", icon: <ShieldCheck size={15} /> },
  { key: "rename", label: "Rename", icon: <FilePenLine size={15} /> },
  { key: "version", label: "Version", icon: <FileClock size={15} /> },
  { key: "cleanup", label: "Cleanup", icon: <ArchiveRestore size={15} /> },
  { key: "crossFunctional", label: "Cross-functional", icon: <GitCompare size={15} /> },
  { key: "aiTagged", label: "AI-tagged", icon: <BrainCircuit size={15} /> }
];

export function ReviewSprintView({ state, productivity, selectedFile, onSelectFile, onProposeRename, onProposeArchive }: ReviewSprintViewProps) {
  const [activeKind, setActiveKind] = useState<ReviewQueueKind | "all">("all");
  const [cursor, setCursor] = useState(0);
  const snapshot = useMemo(() => buildOperationsSnapshot({ state, productivity }), [state, productivity]);
  const items = activeKind === "all" ? snapshot.sprintItems : snapshot.sprintItems.filter((item) => item.kind === activeKind);
  const current = items[Math.min(cursor, Math.max(items.length - 1, 0))];
  const progress = items.length === 0 ? 0 : Math.round(((Math.min(cursor, items.length - 1) + 1) / items.length) * 100);

  useEffect(() => {
    setCursor(0);
  }, [activeKind, snapshot.sprintItems.length]);

  function nextItem() {
    setCursor((currentIndex) => (items.length === 0 ? 0 : Math.min(currentIndex + 1, items.length - 1)));
  }

  return (
    <div className="view-stack ops-view review-sprint">
      <div className="section-title">
        <div>
          <h1>Review Sprint Mode</h1>
          <p>Focused, one-at-a-time decisions for rename, version, cleanup, cross-functional, and AI-tagged review.</p>
        </div>
        <span className="status-pill ready">
          <ShieldCheck size={15} />
          Confirmation protected
        </span>
      </div>

      <section className="sprint-tab-grid">
        {sprintTabs.map((tab) => {
          const count = tab.key === "all" ? snapshot.sprintItems.length : snapshot.sprintItems.filter((item) => item.kind === tab.key).length;
          return (
            <button type="button" className={activeKind === tab.key ? "sprint-tab active" : "sprint-tab"} key={tab.key} onClick={() => setActiveKind(tab.key)}>
              {tab.icon}
              <span>{tab.label}</span>
              <strong>{count}</strong>
            </button>
          );
        })}
      </section>

      <section className="sprint-layout">
        <div className="panel sprint-card">
          {current ? (
            <SprintItem
              item={current}
              selected={selectedFile?.id === current.file.id}
              progress={progress}
              position={Math.min(cursor, items.length - 1) + 1}
              total={items.length}
              onSelectFile={onSelectFile}
              onProposeRename={onProposeRename}
              onProposeArchive={onProposeArchive}
              onNext={nextItem}
            />
          ) : (
            <div className="sprint-empty">
              <ShieldCheck size={34} />
              <strong>No sprint items in this queue</strong>
              <span>Pick another queue or refresh after indexing more files.</span>
            </div>
          )}
        </div>

        <div className="panel sprint-side">
          <div className="panel-header">
            <h2>Sprint Queue</h2>
            <span className="count-pill">{items.length} files</span>
          </div>
          <div className="sprint-mini-list">
            {items.slice(0, 12).map((item, index) => (
              <button type="button" className={index === cursor ? "sprint-mini active" : "sprint-mini"} key={item.id} onClick={() => setCursor(index)}>
                <strong>{item.file.currentName}</strong>
                <span>{item.title}</span>
              </button>
            ))}
            {items.length === 0 && <p className="empty-state">Queue clear.</p>}
          </div>
        </div>
      </section>
    </div>
  );
}

function SprintItem({
  item,
  selected,
  progress,
  position,
  total,
  onSelectFile,
  onProposeRename,
  onProposeArchive,
  onNext
}: {
  item: ReviewQueueItem;
  selected: boolean;
  progress: number;
  position: number;
  total: number;
  onSelectFile: (file: FileRecord) => void;
  onProposeRename: (file: FileRecord) => Promise<void>;
  onProposeArchive: (file: FileRecord) => Promise<void>;
  onNext: () => void;
}) {
  const canRename = item.kind === "rename" || item.kind === "version";
  const canArchive = item.kind === "cleanup";

  return (
    <>
      <div className="sprint-progress">
        <span>{position} of {total}</span>
        <div>
          <i style={{ width: `${progress}%` }} />
        </div>
        <strong>{progress}%</strong>
      </div>

      <div className="sprint-current">
        <span className={`sprint-kind ${item.kind}`}>{item.kind}</span>
        <h2>{item.file.currentName}</h2>
        <p>{item.file.currentPath}</p>
      </div>

      <div className="sprint-decision-grid">
        <div>
          <span>Decision</span>
          <strong>{item.title}</strong>
        </div>
        <div>
          <span>Suggested value</span>
          <strong>{item.proposedValue ?? "Review needed"}</strong>
        </div>
        <div>
          <span>Confidence</span>
          <strong>{Math.round(item.confidence * 100)}%</strong>
        </div>
        <div>
          <span>Priority</span>
          <strong>{item.priority}</strong>
        </div>
      </div>

      <div className="sprint-reason">
        <strong>Why this is here</strong>
        <span>{item.reason}</span>
      </div>

      <div className="sprint-actions">
        <button className={selected ? "action-button ghost active" : "action-button ghost"} type="button" onClick={() => onSelectFile(item.file)}>
          View File
        </button>
        {canRename && (
          <button className="action-button" type="button" onClick={() => void onProposeRename(item.file)}>
            Propose Rename
          </button>
        )}
        {canArchive && (
          <button className="action-button" type="button" onClick={() => void onProposeArchive(item.file)}>
            Archive Review
          </button>
        )}
        <button className="action-button ghost" type="button" onClick={onNext}>
          <SkipForward size={16} />
          Skip
        </button>
        <button className="action-button ghost" type="button" onClick={onNext}>
          Next <ArrowRight size={16} />
        </button>
      </div>
    </>
  );
}
