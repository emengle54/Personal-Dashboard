import { AlertTriangle, BrainCircuit, FileClock, FilePenLine, Tags } from "lucide-react";
import type { DashboardState, FileRecord, SuggestedAction } from "../../types";

interface AiWorkViewProps {
  state: DashboardState;
  onSelectFile: (file: FileRecord) => void;
}

export function AiWorkView({ state, onSelectFile }: AiWorkViewProps) {
  const aiFiles = uniqueFiles([
    ...state.aiTaggedFiles,
    ...state.crossFunctionalFiles.filter((file) => file.isAiTagged || file.detectedDepartment === "AI"),
    ...state.recentFiles.filter((file) => file.isAiTagged || file.detectedDepartment === "AI")
  ]);
  const aiFileIds = new Set(aiFiles.map((file) => file.id));
  const actionFileLookup = new Map(state.recentFiles.map((file) => [file.id, file]));
  for (const file of [...state.aiTaggedFiles, ...state.crossFunctionalFiles, ...state.renameReviewFiles, ...state.versionReviewFiles]) {
    actionFileLookup.set(file.id, file);
  }

  const aiActions = state.suggestedActions.filter((action) => action.fileId !== undefined && aiFileIds.has(action.fileId));
  const renameFiles = aiFiles.filter((file) => file.needsRenameReview);
  const versionFiles = aiFiles.filter((file) => file.needsVersionReview);
  const crossFunctionalAiFiles = aiFiles.filter((file) => file.isCrossFunctional);

  const metrics = [
    { label: "AI files", value: aiFiles.length, icon: BrainCircuit },
    { label: "Cross-functional", value: crossFunctionalAiFiles.length, icon: Tags },
    { label: "Rename review", value: renameFiles.length, icon: FilePenLine },
    { label: "Version review", value: versionFiles.length, icon: FileClock }
  ];

  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>AI Work</h1>
          <p>AI-tagged files, automation workstreams, and review items that need attention.</p>
        </div>
      </div>

      <section className="metrics-grid" aria-label="AI work overview">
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
        <FileBucket title="AI-Tagged Files" files={aiFiles} onSelectFile={onSelectFile} />
        <ActionBucket title="AI Review Actions" actions={aiActions} fileLookup={actionFileLookup} onSelectFile={onSelectFile} />
      </section>

      <section className="content-grid three-col">
        <FileBucket title="Cross-Functional AI" files={crossFunctionalAiFiles} onSelectFile={onSelectFile} />
        <FileBucket title="Rename Review" files={renameFiles} onSelectFile={onSelectFile} />
        <FileBucket title="Version Review" files={versionFiles} onSelectFile={onSelectFile} />
      </section>
    </div>
  );
}

function FileBucket({ title, files, onSelectFile }: { title: string; files: FileRecord[]; onSelectFile: (file: FileRecord) => void }) {
  return (
    <div className="panel small-panel">
      <h2>{title}</h2>
      <div className="file-list compact">
        {files.slice(0, 8).map((file) => (
          <button type="button" className="file-row" key={file.id} onClick={() => onSelectFile(file)}>
            <span className="file-name">{file.currentName}</span>
            <span className="file-meta">{file.detectedDepartment ?? "Unclassified"} · {file.extension}</span>
          </button>
        ))}
        {files.length === 0 && <p className="empty-state">Clear.</p>}
      </div>
    </div>
  );
}

function ActionBucket({
  title,
  actions,
  fileLookup,
  onSelectFile
}: {
  title: string;
  actions: SuggestedAction[];
  fileLookup: Map<number, FileRecord>;
  onSelectFile: (file: FileRecord) => void;
}) {
  return (
    <div className="panel small-panel">
      <div className="panel-header">
        <h2>{title}</h2>
        <AlertTriangle size={18} />
      </div>
      <div className="action-list">
        {actions.slice(0, 8).map((action) => (
          <button
            type="button"
            className="action-row"
            key={action.id}
            onClick={() => {
              const file = action.fileId === undefined ? undefined : fileLookup.get(action.fileId);
              if (file) onSelectFile(file);
            }}
          >
            <strong>{action.title}</strong>
            <span>{action.description}</span>
            <em>{Math.round(action.confidence * 100)}%</em>
          </button>
        ))}
        {actions.length === 0 && <p className="empty-state">No AI review actions pending.</p>}
      </div>
    </div>
  );
}

function uniqueFiles(files: FileRecord[]): FileRecord[] {
  const seen = new Set<number>();
  return files.filter((file) => {
    if (seen.has(file.id)) return false;
    seen.add(file.id);
    return true;
  });
}
