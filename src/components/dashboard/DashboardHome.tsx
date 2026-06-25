import { AlertTriangle, ArchiveRestore, BrainCircuit, Clock3, Copy, FileClock, FilePenLine, Files, Tags } from "lucide-react";
import type { DashboardState, FileRecord } from "../../types";

interface DashboardHomeProps {
  state: DashboardState;
  onSelectFile: (file: FileRecord) => void;
}

export function DashboardHome({ state, onSelectFile }: DashboardHomeProps) {
  const metrics = [
    { label: "Indexed files", value: state.counts.totalFiles, icon: Files },
    { label: "AI-tagged", value: state.counts.aiTaggedFiles, icon: BrainCircuit },
    { label: "Rename review", value: state.counts.renameReviewFiles, icon: FilePenLine },
    { label: "Version review", value: state.counts.versionReviewFiles, icon: FileClock },
    { label: "Cross-functional", value: state.counts.crossFunctionalFiles, icon: Tags },
    { label: "Old-file review", value: state.counts.oldFileReviewFiles, icon: ArchiveRestore },
    { label: "Duplicates", value: state.counts.duplicateCandidates, icon: Copy }
  ];

  return (
    <div className="view-stack">
      <section className="metrics-grid" aria-label="Today's work overview">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div className="metric-card" key={metric.label}>
              <Icon size={20} />
              <span>{metric.label}</span>
              <strong>{metric.value}</strong>
            </div>
          );
        })}
      </section>

      <section className="content-grid two-col">
        <div className="panel">
          <div className="panel-header">
            <h2>Recent Files</h2>
            <Clock3 size={18} />
          </div>
          <div className="file-list compact">
            {state.recentFiles.slice(0, 8).map((file) => (
              <button type="button" className="file-row" key={file.id} onClick={() => onSelectFile(file)}>
                <span className="file-name">{file.currentName}</span>
                <span className="file-meta">{file.detectedDepartment ?? "Unclassified"} · {file.extension}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Suggested Organization Actions</h2>
            <AlertTriangle size={18} />
          </div>
          <div className="action-list">
            {state.suggestedActions.slice(0, 8).map((action) => (
              <button
                type="button"
                className="action-row"
                key={action.id}
                onClick={() => {
                  const file = state.recentFiles.find((candidate) => candidate.id === action.fileId);
                  if (file) onSelectFile(file);
                }}
              >
                <strong>{action.title}</strong>
                <span>{action.description}</span>
                <em>{Math.round(action.confidence * 100)}%</em>
              </button>
            ))}
            {state.suggestedActions.length === 0 && <p className="empty-state">No organization actions pending.</p>}
          </div>
        </div>
      </section>

      <section className="content-grid three-col">
        <FileBucket title="Files Needing Rename Review" files={state.renameReviewFiles} onSelectFile={onSelectFile} />
        <FileBucket title="Files Needing Version Review" files={state.versionReviewFiles} onSelectFile={onSelectFile} />
        <FileBucket title="AI-Tagged Files" files={state.aiTaggedFiles} onSelectFile={onSelectFile} />
      </section>
    </div>
  );
}

function FileBucket({ title, files, onSelectFile }: { title: string; files: FileRecord[]; onSelectFile: (file: FileRecord) => void }) {
  return (
    <div className="panel small-panel">
      <h2>{title}</h2>
      <div className="file-list compact">
        {files.slice(0, 5).map((file) => (
          <button type="button" className="file-row" key={file.id} onClick={() => onSelectFile(file)}>
            <span className="file-name">{file.currentName}</span>
            <span className="file-meta">{file.detectedDepartment ?? "Unclassified"}</span>
          </button>
        ))}
        {files.length === 0 && <p className="empty-state">Clear.</p>}
      </div>
    </div>
  );
}
