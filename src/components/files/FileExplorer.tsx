import { ArrowDownUp, BrainCircuit, FileSearch, Tags } from "lucide-react";
import type { ReactNode } from "react";
import type { FileRecord, SearchResult } from "../../types";

interface FileExplorerProps {
  files: FileRecord[];
  searchResult?: SearchResult;
  selectedFile?: FileRecord;
  onSelectFile: (file: FileRecord) => void;
}

export function FileExplorer({ files, searchResult, selectedFile, onSelectFile }: FileExplorerProps) {
  const visibleFiles = searchResult?.files ?? files;

  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Files</h1>
          <p>{searchResult?.explanation ?? "Indexed local files, metadata, and organization signals."}</p>
        </div>
        <span className="count-pill">{visibleFiles.length} shown</span>
      </div>
      <div className="file-table">
        <div className="file-table-header">
          <span>Name</span>
          <span>Department</span>
          <span>Signals</span>
          <span>Modified</span>
        </div>
        {visibleFiles.map((file) => (
          <button
            type="button"
            className={selectedFile?.id === file.id ? "file-table-row selected" : "file-table-row"}
            key={file.id}
            onClick={() => onSelectFile(file)}
          >
            <span>
              <FileSearch size={16} />
              <strong>{file.currentName}</strong>
              <small>{file.currentPath}</small>
            </span>
            <span>{file.detectedDepartment ?? "Unclassified"}</span>
            <span className="signal-group">
              {file.isAiTagged && <Signal icon={<BrainCircuit size={14} />} label="AI" />}
              {file.isCrossFunctional && <Signal icon={<Tags size={14} />} label="Cross" />}
              {file.needsVersionReview && <Signal icon={<ArrowDownUp size={14} />} label="Version" />}
            </span>
            <span>{formatDate(file.modifiedAt)}</span>
          </button>
        ))}
        {visibleFiles.length === 0 && <p className="empty-state padded">No indexed files matched this view.</p>}
      </div>
    </div>
  );
}

function Signal({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span className="signal">
      {icon}
      {label}
    </span>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleDateString();
}
