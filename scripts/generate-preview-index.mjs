import fs from "node:fs";
import path from "node:path";

const roots = [
  "C:\\Users\\EthanMengle\\OneDrive - Lenz Therapeutics\\Desktop\\VIZZ PI",
  "C:\\Users\\EthanMengle\\OneDrive - Lenz Therapeutics\\Desktop\\Medical Organization",
  "C:\\Users\\EthanMengle\\OneDrive - Lenz Therapeutics\\Desktop\\Dashboard",
  "C:\\Users\\EthanMengle\\OneDrive - Lenz Therapeutics\\Desktop\\Yuvezzi"
];

const allowedExtensions = new Set([".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".txt", ".md", ".png", ".jpg", ".jpeg", ".gif", ".webp"]);
const excludedFragments = [
  "\\node_modules\\",
  "\\.git\\",
  "\\dist\\",
  "\\src-tauri\\target\\",
  "\\target\\",
  "\\cache\\",
  "\\tmp\\",
  "\\temp\\",
  "$RECYCLE.BIN"
];

const departmentKeywords = {
  USMedicalAffairs: ["medical affairs", "us medical", "msl", "field medical", "vizz", "launch", "hcp", "yuvezzi"],
  USPV: ["uspv", "us pv", "us pharmacovigilance", "ae intake", "adverse event", "case intake", "safety intake", "us safety"],
  GlobalPV: ["globalpv", "global pv", "global pharmacovigilance", "global safety", "pv expansion", "aggregate safety", "signal detection"],
  AI: [" ai", "ai ", "artificial intelligence", "agent", "automation", "llm", "machine learning", "prompt", "claude", "kodex", "codex"]
};

const workstreamKeywords = [
  ["VIZZ", ["vizz"]],
  ["AEIntake", ["ae intake", "adverse event", "case intake", "safety intake"]],
  ["MSLTraining", ["msl training", "msl", "field medical training"]],
  ["Expansion", ["expansion", "rollout"]],
  ["AgentWorkflow", ["agent workflow", "master agent", "sub-agent", "agent"]],
  ["ProcessImprovement", ["process improvement", "continuous improvement"]],
  ["SOP", ["sop", "standard operating procedure"]],
  ["Safety", ["safety", "pharmacovigilance", " pv"]],
  ["Launch", ["launch"]],
  ["Training", ["training"]],
  ["Compliance", ["compliance", "audit", "inspection"]]
];

const statusByName = [
  ["Archived", ["archive", "archived"]],
  ["Final", ["final"]],
  ["Review", ["review"]],
  ["Draft", ["draft"]]
];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (shouldExclude(full)) continue;
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.isFile()) {
      const extension = path.extname(entry.name).toLowerCase();
      if (allowedExtensions.has(extension)) out.push(full);
    }
  }
  return out;
}

function shouldExclude(value) {
  const normalized = value.replaceAll("/", "\\");
  const lower = normalized.toLowerCase();
  return excludedFragments.some((fragment) => lower.includes(fragment.toLowerCase()));
}

function fileType(extension) {
  if (extension === ".pdf") return "pdf";
  if (extension === ".docx") return "document";
  if (extension === ".pptx") return "presentation";
  if (extension === ".xlsx" || extension === ".csv") return "spreadsheet";
  if (extension === ".txt") return "text";
  if (extension === ".md") return "markdown";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(extension)) return "image";
  return "unknown";
}

function classify(fullPath) {
  const lower = fullPath.toLowerCase();
  const scores = Object.entries(departmentKeywords)
    .map(([department, keywords]) => [department, keywords.reduce((total, keyword) => total + count(lower, keyword), 0)])
    .sort((a, b) => b[1] - a[1]);
  const strongest = scores[0];
  const primary = strongest && strongest[1] > 0 ? strongest[0] : undefined;
  const secondaries = scores.slice(1).filter(([, score]) => score > 0 && score >= Math.max(1, strongest[1] * 0.45)).map(([department]) => department);
  const isAiTagged = scores.some(([department, score]) => department === "AI" && score > 0);
  const tags = workstreamKeywords
    .filter(([, keywords]) => keywords.some((keyword) => lower.includes(keyword)))
    .map(([tag]) => ({ tag, tagType: "workstream", confidence: 0.76, confirmedByUser: false }));
  if (isAiTagged) tags.push({ tag: "AI", tagType: "ai", confidence: 0.86, confirmedByUser: false });
  return {
    primary,
    confidence: primary ? Math.min(0.95, 0.48 + strongest[1] * 0.12) : 0.15,
    secondaries,
    tags,
    isAiTagged,
    isCrossFunctional: secondaries.length > 0 || (primary !== "AI" && isAiTagged)
  };
}

function count(text, keyword) {
  return text.split(keyword).length - 1;
}

function versionFromName(name) {
  const match = name.match(/(?:^|[_\-\s])V(\d{1,2})(?:[_\-\s.]|$)/i);
  return match ? `V${match[1].padStart(2, "0")}` : undefined;
}

function statusFromName(name) {
  const lower = name.toLowerCase();
  return statusByName.find(([, terms]) => terms.some((term) => lower.includes(term)))?.[0] ?? "Draft";
}

function workstreamFromName(name) {
  const lower = name.toLowerCase();
  return workstreamKeywords.find(([, keywords]) => keywords.some((keyword) => lower.includes(keyword)))?.[0] ?? "General";
}

function docType(name, extension) {
  const lower = name.toLowerCase();
  if (lower.includes("deck") || lower.includes("slide") || extension === ".pptx") return "Deck";
  if (lower.includes("sop")) return "SOP";
  if (lower.includes("guide")) return "ProcessGuide";
  if (lower.includes("spec") || lower.includes("architecture")) return "Spec";
  if (lower.includes("note") || extension === ".md" || extension === ".txt") return "Notes";
  if (lower.includes("summary")) return "Summary";
  if (extension === ".xlsx" || extension === ".csv") return "Tracker";
  if (extension === ".pdf") return "Report";
  return "Brief";
}

function sanitizeToken(value) {
  const cleaned = value
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return cleaned || "General";
}

function isStructured(name) {
  return /^20\d{2}-\d{2}-\d{2}_(USMedicalAffairs|USPV|GlobalPV|AI)_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)?_[A-Za-z0-9]+_V\d{2}_(Draft|Review|Final|Archived)\.[A-Za-z0-9]+$/.test(name);
}

function vagueName(name) {
  const lower = name.toLowerCase();
  return ["final final", "copy", "new document", "untitled", "draft1", "version2", "scan"].some((term) => lower.includes(term));
}

function suggestedRename(name, extension, modifiedAt, department) {
  const date = modifiedAt.toISOString().slice(0, 10);
  const workstream = workstreamFromName(name);
  const project = sanitizeToken(name.replace(extension, "").replace(workstream, ""));
  const type = docType(name, extension);
  const version = versionFromName(name) ?? "V01";
  const status = statusFromName(name);
  return `${date}_${department ?? "AI"}_${sanitizeToken(workstream)}_${project}_${sanitizeToken(type)}_${version}_${status}${extension}`;
}

const files = [];
for (const root of roots) {
  if (!fs.existsSync(root)) continue;
  for (const filePath of walk(root)) {
    const stat = fs.statSync(filePath);
    const name = path.basename(filePath);
    const extension = path.extname(name).toLowerCase();
    const classification = classify(filePath);
    const version = versionFromName(name);
    const departmentSuggestions = [];
    if (classification.primary) {
      departmentSuggestions.push({
        departmentCode: classification.primary,
        relationshipType: "primary",
        confidence: classification.confidence,
        confirmedByUser: false
      });
    }
    for (const department of classification.secondaries) {
      departmentSuggestions.push({ departmentCode: department, relationshipType: "secondary", confidence: 0.58, confirmedByUser: false });
    }
    if (classification.isAiTagged && classification.primary !== "AI" && !departmentSuggestions.some((suggestion) => suggestion.departmentCode === "AI")) {
      departmentSuggestions.push({ departmentCode: "AI", relationshipType: "secondary", confidence: 0.82, confirmedByUser: false });
    }
    files.push({
      id: files.length + 1,
      originalName: name,
      currentName: name,
      originalPath: filePath,
      currentPath: filePath,
      extension,
      fileType: fileType(extension),
      size: stat.size,
      createdAt: stat.birthtime.toISOString(),
      modifiedAt: stat.mtime.toISOString(),
      indexedAt: new Date().toISOString(),
      status: "active",
      detectedDepartment: classification.primary,
      departmentConfidence: classification.confidence,
      tags: classification.tags,
      departmentSuggestions,
      suggestedRename: !isStructured(name) ? suggestedRename(name, extension, stat.mtime, classification.primary) : undefined,
      suggestedNextVersion: version ?? "V01",
      needsRenameReview: !isStructured(name) || vagueName(name),
      needsVersionReview: !version,
      isCrossFunctional: classification.isCrossFunctional,
      isAiTagged: classification.isAiTagged
    });
  }
}

files.sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime());

const output = `import type { FileRecord } from "../types";

export const previewWatchedFolders = ${JSON.stringify(roots, null, 2)} as const;

export const generatedPreviewFiles: FileRecord[] = ${JSON.stringify(files, null, 2)};
`;

const outPath = path.resolve("src/app/localPreviewFiles.generated.ts");
fs.writeFileSync(outPath, output);
console.log(JSON.stringify({ outPath, files: files.length, roots }, null, 2));
