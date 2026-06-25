import { ArchiveRestore, BrainCircuit, FileClock, FilePenLine, GitCompare, ListChecks, ShieldCheck } from "lucide-react";
import type { ElementType } from "react";
import { useMemo, useState } from "react";
import type { DashboardState, FileRecord, ReviewQueueKind } from "../../types";
import { buildReviewQueue, buildReviewSummary } from "../../services/review/reviewQueue";

interface ReviewQueueProps {
  state: DashboardState;
  selectedFile?: FileRecord;
  onSelectFile: (file: FileRecord) => void;
  onProposeRename: (file: FileRecord) => Promise<void>;
  onProposeArchive: (file: FileRecord) => Promise<void>;
}

const queueTabs: Array<{ key: ReviewQueueKind; label: string; icon: ElementType }> = [
  { key: "rename", label: "Rename", icon: FilePenLine },
  { key: "version", label: "Version", icon: FileClock },
  { key: "cleanup", label: "Cleanup", icon: ArchiveRestore },
  { key: "crossFunctional", label: "Cross-functional", icon: GitCompare },
  { key: "aiTagged", label: "AI-tagged", icon: BrainCircuit }
];

export function ReviewQueue({ state, selectedFile, onSelectFile, onProposeRename, onProposeArchive }: ReviewQueueProps) {
  const [activeQueue, setActiveQueue] = useState<ReviewQueueKind>("rename");
  const reviewFiles = useMemo(() => filesForQueue(state, activeQueue), [state, activeQueue]);
  const summary = useMemo(
    () => ({
      ...buildReviewSummary(state.recentFiles, state.safetySettings),
      rename: state.counts.renameReviewFiles,
      version: state.counts.versionReviewFiles,
      cleanup: state.counts.oldFileReviewFiles,
      crossFunctional: state.counts.crossFunctionalFiles,
      aiTagged: state.counts.aiTaggedFiles
    }),
    [state]
  );
  const items = useMemo(() => buildReviewQueue(reviewFiles, state.safetySettings, activeQueue), [reviewFiles, state.safetySettings, activeQueue]);

  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Organization Review</h1>
          <p>Work through naming, versioning, cleanup, AI, and cross-functional queues. Every file change still requires confirmation.</p>
        </div>
        <span className="status-pill ready">
          <ShieldCheck size={15} />
          {state.safetySettings.safetyMode} safety
        </span>
      </div>

      <section className="review-summary-grid">
        <SummaryCard label="Rename" value={summary.rename} icon={FilePenLine} active={activeQueue === "rename"} onClick={() => setActiveQueue("rename")} />
        <SummaryCard label="Version" value={summary.version} icon={FileClock} active={activeQueue === "version"} onClick={() => setActiveQueue("version")} />
        <SummaryCard label="Cleanup" value={summary.cleanup} icon={ArchiveRestore} active={activeQueue === "cleanup"} onClick={() => setActiveQueue("cleanup")} />
        <SummaryCard label="Cross-functional" value={summary.crossFunctional} icon={GitCompare} active={activeQueue === "crossFunctional"} onClick={() => setActiveQueue("crossFunctional")} />
        <SummaryCard label="AI-tagged" value={summary.aiTagged} icon={BrainCircuit} active={activeQueue === "aiTagged"} onClick={() => setActiveQueue("aiTagged")} />
      </section>

      <div className="review-tabs" role="tablist" aria-label="Review queues">
        {queueTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              type="button"
              key={tab.key}
              className={activeQueue === tab.key ? "review-tab active" : "review-tab"}
              onClick={() => setActiveQueue(tab.key)}
            >
              <Icon size={16} />
              {tab.label}
            </button>
          );
        })}
      </div>

      <section className="panel review-panel">
        <div className="panel-header">
          <h2>
            <ListChecks size={18} />
            {queueTabs.find((tab) => tab.key === activeQueue)?.label} queue
          </h2>
          <span className="count-pill">{items.length} files</span>
        </div>

        <div className="review-list">
          {items.map((item) => (
            <div className={selectedFile?.id === item.file.id ? "review-row selected" : "review-row"} key={item.id}>
              <button type="button" className="review-file-main" onClick={() => onSelectFile(item.file)}>
                <strong>{item.file.currentName}</strong>
                <span>{item.file.currentPath}</span>
              </button>
              <div className="review-detail">
                <span>{item.title}</span>
                <strong>{item.proposedValue ?? "Review needed"}</strong>
                <em>{item.reason}</em>
              </div>
              <div className="review-meta">
                <span>{item.file.detectedDepartment ?? "Unclassified"}</span>
                <span>{Math.round(item.confidence * 100)}%</span>
                <span>{item.priority}</span>
              </div>
              <div className="review-actions">
                <button className="action-button ghost" type="button" onClick={() => onSelectFile(item.file)}>
                  View
                </button>
                {(activeQueue === "rename" || activeQueue === "version") && (
                  <button className="action-button" type="button" onClick={() => void onProposeRename(item.file)}>
                    Propose Rename
                  </button>
                )}
                {activeQueue === "cleanup" && (
                  <button className="action-button" type="button" onClick={() => void onProposeArchive(item.file)}>
                    Archive Review
                  </button>
                )}
              </div>
            </div>
          ))}
          {items.length === 0 && <p className="empty-state padded">No files in this queue.</p>}
        </div>
      </section>
    </div>
  );
}

function filesForQueue(state: DashboardState, kind: ReviewQueueKind): FileRecord[] {
  if (kind === "rename") return state.renameReviewFiles;
  if (kind === "version") return state.versionReviewFiles;
  if (kind === "crossFunctional") return state.crossFunctionalFiles;
  if (kind === "aiTagged") return state.aiTaggedFiles;
  return state.recentFiles;
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  active,
  onClick
}: {
  label: string;
  value: number;
  icon: ElementType;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={active ? "review-summary-card active" : "review-summary-card"} onClick={onClick}>
      <Icon size={19} />
      <span>{label}</span>
      <strong>{value}</strong>
    </button>
  );
}
