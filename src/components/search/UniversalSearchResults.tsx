import { Activity, Bot, Building2, FileSearch, ListTodo, Mail } from "lucide-react";
import type { ReactNode } from "react";
import type { FileRecord, UniversalSearchResult } from "../../types";

interface UniversalSearchResultsProps {
  result?: UniversalSearchResult;
  allFiles: FileRecord[];
  selectedFile?: FileRecord;
  onSelectFile: (file: FileRecord) => void;
}

export function UniversalSearchResults({ result, allFiles, selectedFile, onSelectFile }: UniversalSearchResultsProps) {
  if (!result || !result.query) {
    return (
      <div className="view-stack">
        <div className="section-title">
          <div>
            <h1>Search</h1>
            <p>Search files, organization actions, agents, departments, and activity from one place.</p>
          </div>
        </div>
        <p className="empty-state padded">Start typing in the top search bar.</p>
      </div>
    );
  }

  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Search</h1>
          <p>{result.explanation}</p>
        </div>
        <span className="count-pill">{result.total} results</span>
      </div>

      <SearchSection title="Files" count={result.files.length} icon={<FileSearch size={18} />}>
        <div className="file-table compact-search-table">
          {result.files.map((file) => (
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
              <span>{file.fileType}</span>
              <span>{formatDate(file.modifiedAt)}</span>
            </button>
          ))}
          {result.files.length === 0 && <p className="empty-state padded">No file matches.</p>}
        </div>
      </SearchSection>

      <div className="content-grid two-col">
        <SearchSection title="Actions" count={result.actions.length} icon={<ListTodo size={18} />}>
          <div className="action-list">
            {result.actions.map((action) => (
              <button
                type="button"
                className="action-row"
                key={action.id}
                onClick={() => {
                  const file = allFiles.find((candidate) => candidate.id === action.fileId) ?? result.files.find((candidate) => candidate.id === action.fileId);
                  if (file) onSelectFile(file);
                }}
              >
                <strong>{action.title}</strong>
                <span>{action.description}</span>
                <em>{action.actionType}</em>
              </button>
            ))}
            {result.actions.length === 0 && <p className="empty-state">No action matches.</p>}
          </div>
        </SearchSection>

        <SearchSection title="Agents" count={result.agents.length} icon={<Bot size={18} />}>
          <div className="action-list">
            {result.agents.map((agent) => (
              <div className="search-info-row" key={agent.id}>
                <strong>{agent.name}</strong>
                <span>{agent.description}</span>
                <em>{agent.status}</em>
              </div>
            ))}
            {result.agents.length === 0 && <p className="empty-state">No agent matches.</p>}
          </div>
        </SearchSection>

        <SearchSection title="Departments" count={result.departments.length} icon={<Building2 size={18} />}>
          <div className="action-list">
            {result.departments.map((department) => (
              <div className="search-info-row" key={department.code}>
                <strong>{department.name}</strong>
                <span>{department.description}</span>
                <em>{department.code}</em>
              </div>
            ))}
            {result.departments.length === 0 && <p className="empty-state">No department matches.</p>}
          </div>
        </SearchSection>

        <SearchSection title="Email" count={result.email.length} icon={<Mail size={18} />}>
          <div className="action-list">
            {result.email.map((summary) => (
              <div className="search-info-row" key={summary.id}>
                <strong>{summary.subject}</strong>
                <span>{summary.summary}</span>
                <em>{summary.participants.join(", ") || summary.source}</em>
              </div>
            ))}
            {result.email.length === 0 && <p className="empty-state">No email matches.</p>}
          </div>
        </SearchSection>

        <SearchSection title="Activity" count={result.activity.length} icon={<Activity size={18} />}>
          <div className="action-list">
            {result.activity.map((entry) => (
              <div className="search-info-row" key={entry.id}>
                <strong>{entry.actionType}</strong>
                <span>{entry.result ?? entry.userCommand ?? entry.actingAgent}</span>
                <em>{entry.confirmationStatus}</em>
              </div>
            ))}
            {result.activity.length === 0 && <p className="empty-state">No activity matches.</p>}
          </div>
        </SearchSection>
      </div>
    </div>
  );
}

function SearchSection({ title, count, icon, children }: { title: string; count: number; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="panel search-section">
      <div className="panel-header">
        <h2>
          {icon}
          {title}
        </h2>
        <span className="count-pill">{count}</span>
      </div>
      {children}
    </section>
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleDateString();
}
