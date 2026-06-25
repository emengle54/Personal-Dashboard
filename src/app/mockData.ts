import type { ActivityLogEntry, DashboardState, FileRecord } from "../types";
import { buildAgentOrgChart, agentRegistry } from "../agents/master/registry";
import { DEPARTMENTS } from "../services/classification/classificationService";
import { DEFAULT_SAFETY_SETTINGS, isOldFileCandidate } from "../services/safety/safetyPolicy";
import { createInitialEmailAgentState } from "../services/email/emailAgentService";
import { generatedPreviewFiles, previewWatchedFolders } from "./localPreviewFiles.generated";

const now = new Date().toISOString();

export const mockFiles: FileRecord[] = [
  {
    id: 1,
    originalName: "AE intake global process final final.docx",
    currentName: "AE intake global process final final.docx",
    originalPath: "C:\\Sample\\AE intake global process final final.docx",
    currentPath: "C:\\Sample\\AE intake global process final final.docx",
    extension: ".docx",
    fileType: "document",
    size: 245120,
    createdAt: now,
    modifiedAt: now,
    indexedAt: now,
    contentHash: "demo-hash-1",
    status: "active",
    detectedDepartment: "GlobalPV",
    departmentConfidence: 0.82,
    tags: [
      { tag: "AEIntake", tagType: "workstream", confidence: 0.84, confirmedByUser: false },
      { tag: "Safety", tagType: "workstream", confidence: 0.76, confirmedByUser: false }
    ],
    departmentSuggestions: [
      { departmentCode: "GlobalPV", relationshipType: "primary", confidence: 0.82, confirmedByUser: false },
      { departmentCode: "USPV", relationshipType: "secondary", confidence: 0.55, confirmedByUser: false }
    ],
    suggestedRename: "2026-05-22_GlobalPV_AEIntake_GlobalProcess_ProcessGuide_V01_Final.docx",
    suggestedNextVersion: "V01",
    needsRenameReview: true,
    needsVersionReview: true,
    isCrossFunctional: true,
    isAiTagged: false
  },
  {
    id: 2,
    originalName: "AI agent workflow for USPV AE intake.md",
    currentName: "AI agent workflow for USPV AE intake.md",
    originalPath: "C:\\Sample\\AI agent workflow for USPV AE intake.md",
    currentPath: "C:\\Sample\\AI agent workflow for USPV AE intake.md",
    extension: ".md",
    fileType: "markdown",
    size: 11520,
    createdAt: now,
    modifiedAt: now,
    indexedAt: now,
    contentHash: "demo-hash-2",
    status: "active",
    detectedDepartment: "USPV",
    departmentConfidence: 0.88,
    tags: [
      { tag: "AI", tagType: "ai", confidence: 0.9, confirmedByUser: false },
      { tag: "AgentWorkflow", tagType: "workstream", confidence: 0.86, confirmedByUser: false },
      { tag: "AEIntake", tagType: "workstream", confidence: 0.8, confirmedByUser: false }
    ],
    departmentSuggestions: [
      { departmentCode: "USPV", relationshipType: "primary", confidence: 0.88, confirmedByUser: false },
      { departmentCode: "AI", relationshipType: "secondary", confidence: 0.82, confirmedByUser: false }
    ],
    suggestedRename: "2026-05-22_USPV_AgentWorkflow_AEIntake_Workflow_V01_Draft.md",
    suggestedNextVersion: "V01",
    needsRenameReview: true,
    needsVersionReview: true,
    isCrossFunctional: true,
    isAiTagged: true
  },
  {
    id: 3,
    originalName: "2026-05-22_USMedicalAffairs_VIZZ_MSLTraining_Deck_V01_Draft.pptx",
    currentName: "2026-05-22_USMedicalAffairs_VIZZ_MSLTraining_Deck_V01_Draft.pptx",
    originalPath: "C:\\Sample\\2026-05-22_USMedicalAffairs_VIZZ_MSLTraining_Deck_V01_Draft.pptx",
    currentPath: "C:\\Sample\\2026-05-22_USMedicalAffairs_VIZZ_MSLTraining_Deck_V01_Draft.pptx",
    extension: ".pptx",
    fileType: "presentation",
    size: 1887436,
    createdAt: now,
    modifiedAt: now,
    indexedAt: now,
    contentHash: "demo-hash-3",
    status: "active",
    detectedDepartment: "USMedicalAffairs",
    departmentConfidence: 0.93,
    tags: [{ tag: "VIZZ", tagType: "workstream", confidence: 0.9, confirmedByUser: true }],
    departmentSuggestions: [{ departmentCode: "USMedicalAffairs", relationshipType: "primary", confidence: 0.93, confirmedByUser: true }],
    suggestedNextVersion: "V02",
    needsRenameReview: false,
    needsVersionReview: false,
    isCrossFunctional: false,
    isAiTagged: false
  }
];

const mockActivity: ActivityLogEntry[] = [
  {
    id: 1,
    timestamp: now,
    requestingAgent: "Master Agent",
    actingAgent: "File Finder and Organizer Agent",
    userCommand: "Demo initialization",
    parsedIntent: "get_dashboard_state",
    actionType: "load_demo_state",
    targetType: "dashboard",
    confirmationStatus: "not_required",
    result: "Loaded browser fallback state. Desktop mode uses SQLite and filesystem watchers."
  }
];

export function buildMockDashboardState(files: FileRecord[] = generatedPreviewFiles.length > 0 ? generatedPreviewFiles : mockFiles): DashboardState {
  return {
    status: "ready",
    lastUpdated: new Date().toISOString(),
    counts: {
      totalFiles: files.length,
      aiTaggedFiles: files.filter((file) => file.isAiTagged).length,
      crossFunctionalFiles: files.filter((file) => file.isCrossFunctional).length,
      renameReviewFiles: files.filter((file) => file.needsRenameReview).length,
      versionReviewFiles: files.filter((file) => file.needsVersionReview).length,
      duplicateCandidates: 0,
      pendingConfirmations: 0,
      oldFileReviewFiles: files.filter((file) => isOldFileCandidate(file, DEFAULT_SAFETY_SETTINGS)).length
    },
    recentFiles: files,
    activeSearches: [],
    suggestedActions: files
      .filter((file) => file.needsRenameReview || file.needsVersionReview || file.isCrossFunctional)
      .map((file) => ({
        id: file.id,
        title: file.needsRenameReview ? "Rename review" : file.needsVersionReview ? "Version review" : "Cross-functional review",
        description: file.currentName,
        actionType: file.needsRenameReview ? "rename" : file.needsVersionReview ? "version" : "cross_functional",
        confidence: file.departmentConfidence ?? 0.7,
        fileId: file.id
      })),
    renameReviewFiles: files.filter((file) => file.needsRenameReview),
    versionReviewFiles: files.filter((file) => file.needsVersionReview),
    crossFunctionalFiles: files.filter((file) => file.isCrossFunctional),
    aiTaggedFiles: files.filter((file) => file.isAiTagged),
    agents: agentRegistry,
    orgChart: buildAgentOrgChart(agentRegistry),
    activity: mockActivity,
    departments: DEPARTMENTS.map((department, index) => ({
      id: index + 1,
      ...department,
      fileCount: files.filter((file) => file.detectedDepartment === department.code).length,
      aiTaggedCount: files.filter((file) => file.detectedDepartment === department.code && file.isAiTagged).length
    })),
    watchedFolders: Array.from(previewWatchedFolders),
    safetySettings: DEFAULT_SAFETY_SETTINGS,
    emailAgent: createInitialEmailAgentState()
  };
}
