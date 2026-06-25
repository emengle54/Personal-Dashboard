import type { AgentDefinition, AgentTool, FileRecord, MasterAgentResponse, SearchResult } from "../../types";
import { detectDuplicateCandidates } from "../../services/duplicates/duplicateService";
import { needsRenameReview, suggestNameForFile } from "../../services/naming/namingService";
import { parseFileSearchIntent } from "../../services/search/queryParser";
import { DEFAULT_SAFETY_SETTINGS, isOldFileCandidate } from "../../services/safety/safetyPolicy";
import { needsVersionReview } from "../../services/versioning/versioningService";

const fileTools: AgentTool[] = [
  tool("index_folder", "Index selected local folders into SQLite.", ["filesystem_read", "local_database_write"]),
  tool("watch_folder", "Watch selected folders for file changes.", ["filesystem_watch", "local_database_write"]),
  tool("search_files", "Search files by filename, metadata, department, tag, date, type, and extracted content.", ["local_database_read"]),
  tool("preview_file", "Preview files where text or metadata extraction is available.", ["filesystem_read", "local_database_read"]),
  tool("classify_file_department", "Suggest primary department and secondary relationships.", ["local_rules"]),
  tool("suggest_file_tags", "Suggest workstream, AI, and cross-functional tags.", ["local_rules"]),
  tool("suggest_file_name", "Suggest a filename using the structured naming convention.", ["local_rules"]),
  tool("suggest_next_version", "Suggest next V01/V02 style version without overwriting files.", ["local_rules", "local_database_read"]),
  tool("detect_duplicates", "Detect duplicate and near-duplicate files.", ["local_database_read"]),
  tool("detect_cross_functional_files", "Find files that appear to span departments.", ["local_database_read"]),
  tool("propose_rename", "Create a pending rename action that requires confirmation.", ["local_database_write", "user_confirmation"]),
  tool("execute_rename_after_confirmation", "Rename a file only after explicit confirmation.", ["filesystem_write", "user_confirmation"]),
  tool("get_file_history", "Return rename, version, and action history for a file.", ["local_database_read"]),
  tool("log_action", "Write an audit entry for every file action.", ["audit_log_write"])
];

export const fileFinderOrganizerAgent: AgentDefinition = {
  id: "file-finder-organizer-agent",
  name: "File Finder and Organizer Agent",
  type: "sub-agent",
  description: "Indexes, watches, searches, previews, classifies, names, versions, and safely organizes local files.",
  supportedIntents: [
    "index_folder",
    "watch_folder",
    "search_files",
    "preview_file",
    "classify_file_department",
    "suggest_file_tags",
    "suggest_file_name",
    "suggest_next_version",
    "detect_duplicates",
    "detect_cross_functional_files",
    "propose_rename",
    "execute_rename_after_confirmation",
    "get_file_history",
    "log_action"
  ],
  availableTools: fileTools,
  permissions: ["filesystem_read", "filesystem_watch", "local_database_read", "local_database_write", "user_confirmation"],
  status: "active"
};

export class FileFinderOrganizerAgent {
  searchLocalSnapshot(command: string, files: FileRecord[]): MasterAgentResponse {
    const intent = parseFileSearchIntent(command);
    let filtered = files;

    if (intent.department) {
      filtered = filtered.filter((file) => file.detectedDepartment === intent.department || file.departmentSuggestions.some((suggestion) => suggestion.departmentCode === intent.department));
    }

    if (intent.aiOnly) filtered = filtered.filter((file) => file.isAiTagged || file.tags.some((tag) => tag.tag.toLowerCase() === "ai"));
    if (intent.needsRenameReview) filtered = filtered.filter((file) => file.needsRenameReview || needsRenameReview(file.currentName));
    if (intent.needsVersionReview) filtered = filtered.filter((file) => file.needsVersionReview || needsVersionReview(file.currentName));
    if (intent.crossFunctionalOnly) filtered = filtered.filter((file) => file.isCrossFunctional);
    if (intent.duplicateOnly) filtered = detectDuplicateCandidates(files).flatMap((group) => group.files);
    if (intent.oldFileReview) filtered = filtered.filter((file) => isOldFileCandidate(file, DEFAULT_SAFETY_SETTINGS));
    if (intent.fileType) filtered = filtered.filter((file) => file.fileType === intent.fileType || file.extension.includes(intent.fileType ?? ""));

    const queryTerms = command
      .toLowerCase()
      .split(/\s+/)
      .filter((term) => term.length > 2 && !["find", "show", "files", "about", "that", "with", "the", "latest", "newest"].includes(term));

    if (queryTerms.length > 0) {
      filtered = filtered.filter((file) => {
        const haystack = `${file.currentName} ${file.currentPath} ${file.tags.map((tag) => tag.tag).join(" ")}`.toLowerCase();
        return queryTerms.some((term) => haystack.includes(term));
      });
    }

    if (intent.latestOnly) {
      filtered = [...filtered].sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime()).slice(0, 10);
    }

    const searchResult: SearchResult = {
      files: filtered,
      total: filtered.length,
      query: command,
      explanation: `Matched ${filtered.length} file${filtered.length === 1 ? "" : "s"} using local indexed metadata and rule-based filters.`
    };

    return {
      message: searchResult.explanation,
      parsedIntent: intent.intent,
      routedAgentId: fileFinderOrganizerAgent.id,
      searchResult,
      files: filtered
    };
  }

  suggestRename(file: FileRecord) {
    return suggestNameForFile(file);
  }
}

export const fileAgent = new FileFinderOrganizerAgent();

function tool(name: string, description: string, permissionsRequired: string[]): AgentTool {
  return {
    name,
    description,
    inputSchema: {},
    outputSchema: {},
    permissionsRequired
  };
}
