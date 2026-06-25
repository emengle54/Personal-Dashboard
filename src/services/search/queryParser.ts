import type { AgentIntent, DepartmentCode } from "../../types";

export interface FileSearchIntent {
  intent: AgentIntent;
  query: string;
  department?: DepartmentCode;
  aiOnly: boolean;
  latestOnly: boolean;
  needsRenameReview: boolean;
  needsVersionReview: boolean;
  crossFunctionalOnly: boolean;
  duplicateOnly: boolean;
  oldFileReview: boolean;
  fileType?: string;
}

export function parseFileSearchIntent(command: string): FileSearchIntent {
  const lower = command.toLowerCase();
  const department = detectDepartment(lower);

  return {
    intent: lower.includes("rename") ? "propose_rename" : lower.includes("duplicate") ? "detect_duplicates" : "search_files",
    query: command,
    department,
    aiOnly: /\b(ai|agent|automation|llm|claude|kodex)\b/.test(lower),
    latestOnly: /\b(latest|newest|most recent|recent)\b/.test(lower),
    needsRenameReview: /\b(bad name|bad names|poorly named|not named correctly|better name|rename review)\b/.test(lower),
    needsVersionReview: /\b(version|versioning|missing version|next version)\b/.test(lower),
    crossFunctionalOnly: /\b(cross[- ]functional|overlap|both|between)\b/.test(lower),
    duplicateOnly: /\b(duplicate|duplicates|same file)\b/.test(lower),
    oldFileReview: /\b(old|unused|stale|clean|cleanup|archive|delete)\b/.test(lower),
    fileType: detectFileType(lower)
  };
}

function detectDepartment(text: string): DepartmentCode | undefined {
  if (text.includes("global pv") || text.includes("globalpv") || text.includes("global pharmacovigilance")) return "GlobalPV";
  if (text.includes("us pv") || text.includes("uspv") || text.includes("us pharmacovigilance")) return "USPV";
  if (text.includes("medical affairs") || text.includes("msl") || text.includes("vizz")) return "USMedicalAffairs";
  if (/\bai\b|artificial intelligence|agent/.test(text)) return "AI";
  if (text.includes("pharmacovigilance") || text.includes("pv")) return "GlobalPV";
  return undefined;
}

function detectFileType(text: string): string | undefined {
  if (/\bdeck|slides|powerpoint|pptx?\b/.test(text)) return "presentation";
  if (/\bspreadsheet|tracker|xlsx?|csv\b/.test(text)) return "spreadsheet";
  if (/\bdoc|document|word|docx\b/.test(text)) return "document";
  if (/\bpdf\b/.test(text)) return "pdf";
  return undefined;
}
