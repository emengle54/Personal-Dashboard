import { ArchiveRestore, BrainCircuit, CheckCircle2, ExternalLink, FileText, FolderOpen, History, PenLine, ShieldAlert, Tags } from "lucide-react";
import type { ReactNode } from "react";
import type { FilePreview, FileRecord } from "../../types";

interface PreviewPanelProps {
  file?: FileRecord;
  preview?: FilePreview;
  onProposeRename: (file: FileRecord) => Promise<void>;
  onProposeArchive: (file: FileRecord) => Promise<void>;
  onOpenFile: (file: FileRecord) => Promise<void>;
  onRevealFile: (file: FileRecord) => Promise<void>;
}

export function PreviewPanel({ file, preview, onProposeRename, onProposeArchive, onOpenFile, onRevealFile }: PreviewPanelProps) {
  if (!file) {
    return (
      <aside className="preview-panel empty-preview-panel">
        <div className="empty-preview">
          <FileText size={32} />
          <strong>No file selected</strong>
          <span>Select a file to inspect metadata, preview text, and suggested actions.</span>
        </div>
      </aside>
    );
  }

  return (
    <aside className="preview-panel">
      <div className="preview-header">
        <FileText size={22} />
        <div>
          <h2>{file.currentName}</h2>
          <p>{file.currentPath}</p>
        </div>
      </div>

      <div className="preview-actions">
        <button className="action-button" type="button" onClick={() => void onOpenFile(file)}>
          <ExternalLink size={16} />
          Open
        </button>
        <button className="action-button ghost" type="button" onClick={() => void onRevealFile(file)}>
          <FolderOpen size={16} />
          Show
        </button>
        <button className="action-button" type="button" onClick={() => void onProposeRename(file)}>
          <PenLine size={16} />
          Rename
        </button>
        <button className="action-button ghost" type="button" disabled>
          <History size={16} />
          History
        </button>
        <button className="action-button ghost" type="button" onClick={() => void onProposeArchive(file)}>
          <ArchiveRestore size={16} />
          Archive
        </button>
      </div>

      <div className="detail-grid">
        <Detail icon={<FolderOpen size={15} />} label="Type" value={`${file.fileType} ${file.extension}`} />
        <Detail icon={<Tags size={15} />} label="Department" value={file.detectedDepartment ?? "Unclassified"} />
        <Detail icon={<BrainCircuit size={15} />} label="AI tag" value={file.isAiTagged ? "Yes" : "No"} />
        <Detail icon={<ShieldAlert size={15} />} label="Cross-functional" value={file.isCrossFunctional ? "Review" : "No"} />
        <Detail icon={<CheckCircle2 size={15} />} label="Next version" value={file.suggestedNextVersion ?? "V01"} />
      </div>

      <div className="suggestion-box">
        <span>Suggested rename</span>
        <strong>{file.suggestedRename ?? "No rename suggested"}</strong>
      </div>

      <div className="tag-strip">
        {file.tags.map((tag) => (
          <span key={`${tag.tag}-${tag.tagType}`} className={tag.tagType === "ai" ? "tag ai" : "tag"}>
            {tag.tag}
          </span>
        ))}
      </div>

      <div className="preview-content">
        <div className="panel-header compact-header">
          <h3>Preview</h3>
          <span>{preview?.extractionStatus ?? "pending"}</span>
        </div>
        <pre>{preview?.previewText ?? "Loading preview metadata..."}</pre>
      </div>
    </aside>
  );
}

function Detail({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="detail-item">
      {icon}
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
