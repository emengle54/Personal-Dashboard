import type { DepartmentCode, DocumentStatus, FileRecord } from "../../types";
import type { StandardFileDraft, StandardFileProposal } from "../../types/safety";
import { classifyDepartment, detectWorkstream } from "../classification/classificationService";
import { getVersionFromName } from "../versioning/versioningService";

export interface NamingInput {
  originalName: string;
  modifiedAt?: string;
  extension?: string;
  department?: DepartmentCode;
  workstream?: string;
  project?: string;
  documentType?: string;
  version?: string;
  status?: DocumentStatus;
  extractedText?: string;
}

export interface NamingSuggestion {
  proposedName: string;
  confidence: number;
  reason: string;
  needsReview: boolean;
}

const ACCEPTED_DEPARTMENTS: DepartmentCode[] = ["USMedicalAffairs", "USPV", "GlobalPV", "AI"];
const ACCEPTED_STATUSES: DocumentStatus[] = ["Draft", "Review", "Final", "Archived"];

const DOCUMENT_TYPE_BY_EXTENSION: Record<string, string> = {
  ".ppt": "Deck",
  ".pptx": "Deck",
  ".doc": "Memo",
  ".docx": "Memo",
  ".pdf": "Report",
  ".xlsx": "Tracker",
  ".xls": "Tracker",
  ".csv": "Tracker",
  ".md": "Notes",
  ".txt": "Notes"
};

const DOCUMENT_TYPE_KEYWORDS: Array<[string, string[]]> = [
  ["Deck", ["deck", "slides", "presentation", "ppt"]],
  ["SOP", ["sop", "standard operating procedure"]],
  ["ProcessGuide", ["process guide", "guide", "playbook"]],
  ["Spec", ["spec", "requirements", "architecture"]],
  ["Notes", ["notes", "meeting notes"]],
  ["Summary", ["summary", "recap"]],
  ["Report", ["report", "analysis"]],
  ["Tracker", ["tracker", "log", "spreadsheet"]],
  ["Template", ["template"]],
  ["Workflow", ["workflow", "process map"]],
  ["Brief", ["brief", "one pager"]]
];

export function buildStructuredFilename(input: NamingInput): NamingSuggestion {
  const extension = normalizeExtension(input.extension ?? extensionFromName(input.originalName));
  const date = normalizeDate(input.modifiedAt);
  const classification = classifyDepartment({
    filename: input.originalName,
    text: input.extractedText,
    extension
  });
  const department = input.department ?? classification.primaryDepartment ?? "AI";
  const workstream = sanitizeToken(input.workstream ?? detectWorkstream(`${input.originalName} ${input.extractedText ?? ""}`));
  const project = sanitizeToken(input.project ?? inferProject(input.originalName, workstream));
  const documentType = sanitizeToken(input.documentType ?? inferDocumentType(input.originalName, extension));
  const version = normalizeVersion(input.version ?? getVersionFromName(input.originalName) ?? "V01");
  const status = normalizeStatus(input.status ?? inferStatus(input.originalName));

  const tokens = [date, department, workstream, project, documentType, version, status].filter(Boolean);
  const proposedName = `${tokens.join("_")}${extension}`;
  const confidence = Math.min(0.93, classification.confidence + (project ? 0.1 : 0));

  return {
    proposedName,
    confidence,
    reason: "Built from the required naming convention using file date, department signals, workstream, document type, version, and status.",
    needsReview: !classification.primaryDepartment || confidence < 0.7
  };
}

export function suggestNameForFile(file: Pick<FileRecord, "currentName" | "modifiedAt" | "extension" | "detectedDepartment">): NamingSuggestion {
  return buildStructuredFilename({
    originalName: file.currentName,
    modifiedAt: file.modifiedAt,
    extension: file.extension,
    department: file.detectedDepartment
  });
}

export function createStandardFilename(draft: StandardFileDraft): StandardFileProposal {
  const normalizedExtension = normalizeExtension(draft.extension);
  const normalizedVersion = normalizeVersion(draft.version);
  const filename = [
    draft.date,
    draft.department,
    sanitizeToken(draft.workstream),
    sanitizeToken(draft.project),
    sanitizeToken(draft.documentType),
    normalizedVersion,
    draft.status
  ].join("_") + normalizedExtension;

  const folder = draft.folderPath?.trim();
  return {
    filename,
    fullPath: folder ? `${folder.replace(/[\\/]$/, "")}\\${filename}` : undefined,
    draft: { ...draft, extension: normalizedExtension, version: normalizedVersion },
    reason: "Generated directly from the dashboard naming standard so new work starts with the right nomenclature.",
    confidence: 0.96
  };
}

export function isStructuredFilename(filename: string): boolean {
  const pattern = /^20\d{2}-\d{2}-\d{2}_(USMedicalAffairs|USPV|GlobalPV|AI)_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)?_[A-Za-z0-9]+_V\d{2}_(Draft|Review|Final|Archived)\.[A-Za-z0-9]+$/;
  return pattern.test(filename);
}

export function needsRenameReview(filename: string): boolean {
  if (!filename.trim()) return true;
  if (isStructuredFilename(filename)) return false;
  const lower = filename.toLowerCase();
  const vagueNames = ["final final", "copy", "new document", "untitled", "draft1", "version2", "scan"];
  return vagueNames.some((fragment) => lower.includes(fragment)) || !/_V\d{2}_/.test(filename);
}

export function sanitizeToken(value: string): string {
  const cleaned = value
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");

  return cleaned || "General";
}

export function normalizeVersion(value: string): string {
  const match = value.match(/v?(\d{1,2})/i);
  if (!match) return "V01";
  return `V${match[1].padStart(2, "0")}`;
}

function normalizeDate(value?: string): string {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
}

function normalizeExtension(extension: string): string {
  if (!extension) return "";
  return extension.startsWith(".") ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
}

function extensionFromName(filename: string): string {
  const index = filename.lastIndexOf(".");
  return index >= 0 ? filename.slice(index) : "";
}

function inferDocumentType(filename: string, extension: string): string {
  const lower = filename.toLowerCase();
  const matched = DOCUMENT_TYPE_KEYWORDS.find(([, keywords]) => keywords.some((keyword) => lower.includes(keyword)));
  return matched?.[0] ?? DOCUMENT_TYPE_BY_EXTENSION[extension.toLowerCase()] ?? "Brief";
}

function inferProject(filename: string, workstream: string): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .replace(/20\d{2}-\d{2}-\d{2}/g, "")
    .replace(/V\d{1,2}/gi, "")
    .replace(new RegExp(workstream, "ig"), "");
  const words = base
    .split(/[_\-\s]+/)
    .filter((word) => word && !ACCEPTED_DEPARTMENTS.includes(word as DepartmentCode) && !ACCEPTED_STATUSES.includes(word as DocumentStatus));
  return words.slice(0, 3).join(" ") || "General";
}

function inferStatus(filename: string): DocumentStatus {
  const lower = filename.toLowerCase();
  if (lower.includes("archive")) return "Archived";
  if (lower.includes("final")) return "Final";
  if (lower.includes("review")) return "Review";
  return "Draft";
}

function normalizeStatus(value: string): DocumentStatus {
  const match = ACCEPTED_STATUSES.find((status) => status.toLowerCase() === value.toLowerCase());
  return match ?? "Draft";
}
