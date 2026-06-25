import type { DepartmentCode, FileTag } from "../../types";

export interface ClassificationInput {
  filename: string;
  text?: string;
  extension?: string;
}

export interface DepartmentClassification {
  primaryDepartment?: DepartmentCode;
  confidence: number;
  secondaryDepartments: DepartmentCode[];
  tags: FileTag[];
  isCrossFunctional: boolean;
  isAiTagged: boolean;
  rationale: string;
}

const DEPARTMENT_KEYWORDS: Record<DepartmentCode, string[]> = {
  USMedicalAffairs: [
    "medical affairs",
    "us medical",
    "msl",
    "field medical",
    "vizz",
    "launch",
    "scientific exchange",
    "hcp"
  ],
  USPV: [
    "uspv",
    "us pv",
    "us pharmacovigilance",
    "ae intake",
    "adverse event",
    "case intake",
    "safety intake",
    "us safety"
  ],
  GlobalPV: [
    "globalpv",
    "global pv",
    "global pharmacovigilance",
    "global safety",
    "pv expansion",
    "pharmacovigilance expansion",
    "aggregate safety",
    "signal detection"
  ],
  AI: [
    "ai",
    "artificial intelligence",
    "agent",
    "automation",
    "llm",
    "machine learning",
    "prompt",
    "claude",
    "kodex",
    "codex",
    "workflow automation"
  ]
};

export const DEPARTMENTS: Array<{ name: string; code: DepartmentCode; description: string }> = [
  {
    name: "US Medical Affairs",
    code: "USMedicalAffairs",
    description: "US medical affairs, MSL enablement, training, launch, and VIZZ work."
  },
  {
    name: "US Pharmacovigilance",
    code: "USPV",
    description: "US pharmacovigilance, adverse event intake, safety processes, and compliance."
  },
  {
    name: "Global Pharmacovigilance",
    code: "GlobalPV",
    description: "Global PV operations, expansion, safety governance, and worldwide process work."
  },
  {
    name: "AI",
    code: "AI",
    description: "Standalone AI strategy, agent architecture, automation, and cross-functional AI work."
  }
];

const WORKSTREAM_KEYWORDS: Record<string, string[]> = {
  VIZZ: ["vizz"],
  AEIntake: ["ae intake", "adverse event", "case intake", "safety intake"],
  MSLTraining: ["msl training", "msl", "field medical training"],
  Expansion: ["expansion", "scale", "rollout"],
  AgentWorkflow: ["agent workflow", "master agent", "sub-agent", "agent"],
  ProcessImprovement: ["process improvement", "continuous improvement"],
  SOP: ["sop", "standard operating procedure"],
  Safety: ["safety", "pharmacovigilance", "pv"],
  Launch: ["launch"],
  Training: ["training"],
  Compliance: ["compliance", "audit", "inspection"]
};

export function classifyDepartment(input: ClassificationInput): DepartmentClassification {
  const haystack = `${input.filename} ${input.text ?? ""}`.toLowerCase();
  const scores = Object.entries(DEPARTMENT_KEYWORDS).map(([department, keywords]) => {
    const score = keywords.reduce((total, keyword) => total + countKeyword(haystack, keyword), 0);
    return { department: department as DepartmentCode, score };
  });

  scores.sort((a, b) => b.score - a.score);
  const strongest = scores[0];
  const nonZero = scores.filter((score) => score.score > 0);
  const secondaryDepartments = nonZero
    .slice(1)
    .filter((score) => strongest && score.score >= Math.max(1, strongest.score * 0.45))
    .map((score) => score.department);

  const primaryDepartment = strongest?.score ? strongest.department : undefined;
  const confidence = strongest?.score ? Math.min(0.95, 0.48 + strongest.score * 0.12) : 0.15;
  const isAiTagged = nonZero.some((score) => score.department === "AI");
  const isCrossFunctional = secondaryDepartments.length > 0 || (primaryDepartment !== "AI" && isAiTagged);

  const tags: FileTag[] = detectWorkstreamTags(haystack).map((tag) => ({
    tag,
    tagType: tag === "AI" ? "ai" : "workstream",
    confidence: tag === "AI" ? 0.9 : 0.76,
    confirmedByUser: false
  }));

  if (isAiTagged && !tags.some((tag) => tag.tag === "AI")) {
    tags.push({ tag: "AI", tagType: "ai", confidence: 0.86, confirmedByUser: false });
  }

  return {
    primaryDepartment,
    confidence,
    secondaryDepartments,
    tags,
    isCrossFunctional,
    isAiTagged,
    rationale: primaryDepartment
      ? `Matched ${primaryDepartment} language in filename or extracted text.`
      : "No strong department signal found; user confirmation is recommended."
  };
}

export function detectWorkstream(filenameOrText: string): string {
  const text = filenameOrText.toLowerCase();
  for (const [workstream, keywords] of Object.entries(WORKSTREAM_KEYWORDS)) {
    if (keywords.some((keyword) => text.includes(keyword))) {
      return workstream;
    }
  }
  return "General";
}

export function detectWorkstreamTags(filenameOrText: string): string[] {
  const text = filenameOrText.toLowerCase();
  const tags = Object.entries(WORKSTREAM_KEYWORDS)
    .filter(([, keywords]) => keywords.some((keyword) => text.includes(keyword)))
    .map(([workstream]) => workstream);

  if (DEPARTMENT_KEYWORDS.AI.some((keyword) => text.includes(keyword))) {
    tags.push("AI");
  }

  return Array.from(new Set(tags));
}

function countKeyword(text: string, keyword: string): number {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = text.match(new RegExp(escaped, "g"));
  return matches?.length ?? 0;
}
