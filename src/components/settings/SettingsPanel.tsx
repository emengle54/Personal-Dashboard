import { ArchiveRestore, Bot, Database, FilePlus2, FolderPlus, Pause, Shield, ShieldCheck, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { createStandardFilename } from "../../services/naming/namingService";
import { isClaudeReady } from "../../services/ai/claudeStatus";
import type { OpenAiConnectionStatus, SafetySettings, StandardFileDraft } from "../../types";

interface SettingsPanelProps {
  watchedFolders: string[];
  safetySettings: SafetySettings;
  openAiStatus?: OpenAiConnectionStatus;
  onIndexFolder: () => Promise<void>;
  onUpdateSafetySettings: (settings: SafetySettings) => Promise<void>;
  onSaveOpenAiSettings: (apiKey: string, model: string) => Promise<void>;
  onClearOpenAiSettings: () => Promise<void>;
  onProposeStandardFile: (draft: StandardFileDraft) => Promise<void>;
  onExportAuditLog: () => void;
  statusMessage?: string;
}

const today = new Date().toISOString().slice(0, 10);

export function SettingsPanel({
  watchedFolders,
  safetySettings,
  openAiStatus,
  onIndexFolder,
  onUpdateSafetySettings,
  onSaveOpenAiSettings,
  onClearOpenAiSettings,
  onProposeStandardFile,
  onExportAuditLog,
  statusMessage
}: SettingsPanelProps) {
  const [draft, setDraft] = useState<StandardFileDraft>({
    date: today,
    department: "USPV",
    workstream: "AEIntake",
    project: "ProcessImprovement",
    documentType: "ProcessGuide",
    version: "V01",
    status: "Draft",
    extension: ".md",
    templateKind: "notes"
  });
  const [openAiApiKey, setOpenAiApiKey] = useState("");
  const [openAiModel, setOpenAiModel] = useState(openAiStatus?.model ?? "claude-sonnet-4-6");
  const proposal = useMemo(() => createStandardFilename(draft), [draft]);
  const claudeReady = isClaudeReady(openAiStatus);
  const keyPlaceholder =
    openAiStatus?.source === "settings"
      ? "Saved locally; enter a new key to replace"
      : openAiStatus?.source === "environment"
        ? "Loaded from environment; paste a key to save locally"
        : "Paste Anthropic API key";

  function updateSafety(partial: Partial<SafetySettings>) {
    void onUpdateSafetySettings({ ...safetySettings, ...partial });
  }

  return (
    <div className="view-stack">
      <div className="section-title">
        <div>
          <h1>Settings</h1>
          <p>Local-first controls for indexed folders, safety mode, naming standards, and confirmed file actions.</p>
        </div>
      </div>
      <div className="settings-grid">
        <div className="panel">
          <div className="panel-header">
            <h2>Balanced Safety Mode</h2>
            <ShieldCheck size={18} />
          </div>
          <div className="settings-form">
            <label>
              Mode
              <select value={safetySettings.safetyMode} onChange={(event) => updateSafety({ safetyMode: event.target.value as SafetySettings["safetyMode"] })}>
                <option value="balanced">Balanced</option>
                <option value="strict">Strict</option>
                <option value="review">Review</option>
              </select>
            </label>
            <Toggle
              label="Confirm every file change"
              checked={safetySettings.requireConfirmationForAllMutations}
              onChange={(checked) => updateSafety({ requireConfirmationForAllMutations: checked })}
            />
            <Toggle
              label="Backup before rename, archive, or create"
              checked={safetySettings.backupBeforeMutation}
              onChange={(checked) => updateSafety({ backupBeforeMutation: checked })}
            />
            <Toggle
              label="Archive instead of delete"
              checked={safetySettings.archiveInsteadOfDelete}
              onChange={(checked) => updateSafety({ archiveInsteadOfDelete: checked, deleteDisabled: checked })}
            />
            <Toggle
              label="Bulk actions are dry-run only"
              checked={safetySettings.bulkActionsDryRunOnly}
              onChange={(checked) => updateSafety({ bulkActionsDryRunOnly: checked })}
            />
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Nomenclature Monitor</h2>
            <ArchiveRestore size={18} />
          </div>
          <div className="settings-form">
            <Toggle
              label="Flag nonstandard names"
              checked={safetySettings.namingStandardEnforced}
              onChange={(checked) => updateSafety({ namingStandardEnforced: checked })}
            />
            <Toggle
              label="Flag missing versions"
              checked={safetySettings.versioningStandardEnforced}
              onChange={(checked) => updateSafety({ versioningStandardEnforced: checked })}
            />
            <label>
              Old-file review after days
              <input
                type="number"
                min={30}
                max={3650}
                value={safetySettings.oldFileReviewDays}
                onChange={(event) => updateSafety({ oldFileReviewDays: Number(event.target.value) })}
              />
            </label>
            <label>
              Max file size indexed, MB
              <input
                type="number"
                min={1}
                max={2048}
                value={safetySettings.maxFileSizeMb}
                onChange={(event) => updateSafety({ maxFileSizeMb: Number(event.target.value) })}
              />
            </label>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Claude API</h2>
            <Bot size={18} />
          </div>
          <div className="settings-form">
            <p className={claudeReady ? "status-message" : "status-message danger"}>
              {openAiStatus?.label ?? "Claude API status has not been checked yet."}
            </p>
            <label>
              API key
              <input
                type="password"
                value={openAiApiKey}
                placeholder={keyPlaceholder}
                onChange={(event) => setOpenAiApiKey(event.target.value)}
                autoComplete="off"
              />
            </label>
            <label>
              Claude model
              <input value={openAiModel} onChange={(event) => setOpenAiModel(event.target.value)} placeholder="claude-sonnet-4-6" />
            </label>
            <button className="action-button" type="button" onClick={() => void onSaveOpenAiSettings(openAiApiKey, openAiModel)}>
              <Bot size={16} />
              Save Claude API
            </button>
            <button className="action-button ghost" type="button" onClick={() => void onClearOpenAiSettings()} disabled={openAiStatus?.source !== "settings"}>
              <Trash2 size={16} />
              Clear Claude Key
            </button>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Indexed Folders</h2>
            <FolderPlus size={18} />
          </div>
          <button className="action-button" type="button" onClick={() => void onIndexFolder()}>
            <FolderPlus size={16} />
            Select Folder to Index
          </button>
          <div className="folder-list">
            {watchedFolders.map((folder) => (
              <span key={folder}>{folder}</span>
            ))}
            {watchedFolders.length === 0 && <p className="empty-state">No folders selected yet.</p>}
          </div>
          {statusMessage && <p className="status-message">{statusMessage}</p>}
        </div>
        <div className="panel">
          <div className="panel-header">
            <h2>Create Standard File</h2>
            <FilePlus2 size={18} />
          </div>
          <div className="settings-form two-column-form">
            <label>
              Department
              <select value={draft.department} onChange={(event) => setDraft({ ...draft, department: event.target.value as StandardFileDraft["department"] })}>
                <option value="USMedicalAffairs">US Medical Affairs</option>
                <option value="USPV">US Pharmacovigilance</option>
                <option value="GlobalPV">Global Pharmacovigilance</option>
                <option value="AI">AI</option>
              </select>
            </label>
            <label>
              Folder path
              <input
                value={draft.folderPath ?? ""}
                placeholder={watchedFolders[0] ?? "Desktop mode: enter or index a folder first"}
                onChange={(event) => setDraft({ ...draft, folderPath: event.target.value })}
              />
            </label>
            <label>
              Workstream
              <input value={draft.workstream} onChange={(event) => setDraft({ ...draft, workstream: event.target.value })} />
            </label>
            <label>
              Project
              <input value={draft.project} onChange={(event) => setDraft({ ...draft, project: event.target.value })} />
            </label>
            <label>
              Document type
              <input value={draft.documentType} onChange={(event) => setDraft({ ...draft, documentType: event.target.value })} />
            </label>
            <label>
              Version
              <input value={draft.version} onChange={(event) => setDraft({ ...draft, version: event.target.value })} />
            </label>
            <label>
              Extension
              <select value={draft.extension} onChange={(event) => setDraft({ ...draft, extension: event.target.value })}>
                <option value=".md">Markdown</option>
                <option value=".txt">Text</option>
                <option value=".csv">CSV</option>
              </select>
            </label>
            <label>
              Template
              <select value={draft.templateKind} onChange={(event) => setDraft({ ...draft, templateKind: event.target.value as StandardFileDraft["templateKind"] })}>
                <option value="notes">Notes</option>
                <option value="memo">Memo</option>
                <option value="tracker">Tracker</option>
                <option value="blank">Blank</option>
              </select>
            </label>
            <label>
              Status
              <select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as StandardFileDraft["status"] })}>
                <option value="Draft">Draft</option>
                <option value="Review">Review</option>
                <option value="Final">Final</option>
                <option value="Archived">Archived</option>
              </select>
            </label>
          </div>
          <div className="suggestion-box standard-name-box">
            <span>Generated name</span>
            <strong>{proposal.filename}</strong>
          </div>
          <button className="action-button" type="button" onClick={() => void onProposeStandardFile(draft)}>
            <FilePlus2 size={16} />
            Propose File Creation
          </button>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2>Local Controls</h2>
            <Shield size={18} />
          </div>
          <div className="button-stack">
            <button className="action-button ghost" type="button" disabled>
              <Pause size={16} />
              Pause Indexing
            </button>
            <button className="action-button ghost" type="button" onClick={onExportAuditLog}>
              <Database size={16} />
              Export Audit Log
            </button>
            <button className="action-button danger" type="button" disabled>
              <Trash2 size={16} />
              Delete Local Index
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="toggle-row">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
