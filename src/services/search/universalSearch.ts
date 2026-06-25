import type { DashboardState, UniversalSearchResult } from "../../types";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "for",
  "from",
  "i",
  "in",
  "look",
  "looking",
  "me",
  "of",
  "show",
  "the",
  "to",
  "with"
]);

export function universalSearch(state: DashboardState, rawQuery: string): UniversalSearchResult {
  const query = rawQuery.trim();
  const terms = tokenize(query);

  if (!query) {
    return {
      query,
      total: 0,
      files: [],
      actions: [],
      agents: [],
      departments: [],
      activity: [],
      email: [],
      explanation: "Enter a search term to find files, actions, agents, departments, and activity."
    };
  }

  const files = rankedMatches(state.recentFiles, terms, (file) => [
    file.currentName,
    file.currentPath,
    file.detectedDepartment,
    file.fileType,
    file.extension,
    file.suggestedRename,
    file.suggestedNextVersion,
    file.tags.map((tag) => tag.tag).join(" "),
    file.departmentSuggestions.map((department) => department.departmentCode).join(" ")
  ]).slice(0, 100);

  const actions = rankedMatches(state.suggestedActions, terms, (action) => [
    action.title,
    action.description,
    action.actionType,
    action.fileId?.toString()
  ]).slice(0, 40);

  const agents = rankedMatches(state.agents, terms, (agent) => [
    agent.name,
    agent.id,
    agent.description,
    agent.status,
    agent.supportedIntents.join(" "),
    agent.availableTools.map((tool) => tool.name).join(" ")
  ]).slice(0, 20);

  const departments = rankedMatches(state.departments, terms, (department) => [
    department.name,
    department.code,
    department.description
  ]).slice(0, 10);

  const activity = rankedMatches(state.activity, terms, (entry) => [
    entry.requestingAgent,
    entry.actingAgent,
    entry.actionType,
    entry.confirmationStatus,
    entry.result,
    entry.error,
    entry.filePath,
    entry.userCommand
  ]).slice(0, 40);

  const email = rankedMatches(state.emailAgent.summaries, terms, (summary) => [
    summary.subject,
    summary.summary,
    summary.participants.join(" "),
    summary.source
  ]).slice(0, 20);

  const total = files.length + actions.length + agents.length + departments.length + activity.length + email.length;

  return {
    query,
    total,
    files,
    actions,
    agents,
    departments,
    activity,
    email,
    explanation: total
      ? `Found ${total} result${total === 1 ? "" : "s"} across files, actions, agents, departments, email, and activity.`
      : `No local dashboard results matched "${query}".`
  };
}

function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((term) => term.trim())
    .filter((term) => term.length > 1 && !STOP_WORDS.has(term));
}

function rankedMatches<T>(items: T[], terms: string[], fields: (item: T) => Array<string | number | boolean | null | undefined>): T[] {
  if (terms.length === 0) return [];
  return items
    .map((item) => {
      const haystack = fields(item)
        .filter((field): field is string | number | boolean => field !== undefined && field !== null)
        .join(" ")
        .toLowerCase();
      const score = terms.reduce((total, term) => {
        if (haystack.includes(term)) return total + (haystack.split(term).length - 1);
        return total;
      }, 0);
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}
