import type { AgentDefinition, MasterAgentResponse, ParsedTask } from "../../types";
import { parseFileSearchIntent } from "../../services/search/queryParser";
import { buildAgentOrgChart, agentRegistry } from "./registry";

const FILE_COMMAND_HINTS = [
  "file",
  "folder",
  "find",
  "search",
  "preview",
  "rename",
  "version",
  "duplicate",
  "old",
  "unused",
  "stale",
  "clean",
  "cleanup",
  "archive",
  "delete",
  "department",
  "tag",
  "pharmacovigilance",
  "medical affairs",
  "vizz",
  "ae intake",
  "ai"
];

export class MasterAgent {
  constructor(private readonly agents: AgentDefinition[] = agentRegistry) {}

  parse(command: string): ParsedTask {
    const normalized = command.toLowerCase();

    if (normalized.includes("what agents") || normalized.includes("list agents")) {
      return this.task(command, "list_agents", "master-agent", 0.95, false);
    }

    if (normalized.includes("org chart") || normalized.includes("organizational chart")) {
      return this.task(command, "show_agent_org_chart", "master-agent", 0.92, false);
    }

    if (normalized.includes("email") || normalized.includes("outlook")) {
      if (normalized.includes("search") || normalized.includes("find")) {
        return this.task(command, "search_email", "email-agent", 0.82, false);
      }
      if (normalized.includes("draft") || normalized.includes("compose") || normalized.includes("send")) {
        return this.task(command, "draft_email", "email-agent", 0.82, true);
      }
      return this.task(command, "future_handoff", "email-agent", 0.78, false);
    }

    if (normalized.includes("kodex")) {
      return this.task(command, "future_handoff", "kodex-agent", 0.78, false);
    }

    // --- AI systems handoff ("ask claude", "open chatgpt", ...) ---
    const aiSystem = detectAiSystem(normalized);
    if (aiSystem) {
      return this.task(command, "ai_handoff", "claude-agent", 0.88, false, { system: aiSystem });
    }

    // --- Add a task / note ---
    const taskTitle = extractTaskTitle(command, normalized);
    if (taskTitle) {
      return this.task(command, "add_task", "task-agent", 0.9, false, { title: taskTitle });
    }
    const noteBody = extractNoteBody(command, normalized);
    if (noteBody) {
      return this.task(command, "add_note", "task-agent", 0.9, false, { body: noteBody });
    }

    // --- Web search ("search the web for ...", "google ...") ---
    const webQuery = extractWebSearch(command, normalized);
    if (webQuery) {
      return this.task(command, "web_search", "local-app-launcher-agent", 0.84, false, { query: webQuery });
    }

    // --- Open a URL ("open github.com", "go to https://...") ---
    const url = extractUrl(command);
    if (url) {
      return this.task(command, "open_url", "local-app-launcher-agent", 0.86, false, { url });
    }

    // --- Launch a local app ("open outlook", "launch excel") ---
    if (LAUNCH_VERBS.some((verb) => normalized.includes(verb)) && !normalized.includes("file")) {
      const appId = detectApp(normalized);
      if (appId) {
        return this.task(command, "launch_app", "local-app-launcher-agent", 0.87, false, { appId });
      }
    }

    if (FILE_COMMAND_HINTS.some((hint) => normalized.includes(hint))) {
      const fileIntent = parseFileSearchIntent(command);
      return this.task(command, fileIntent.intent, "file-finder-organizer-agent", 0.86, fileIntent.intent.includes("rename"));
    }

    return this.task(command, "route_task", "master-agent", 0.45, false, {
      note: "No specialized agent matched confidently."
    });
  }

  answerLocally(command: string): MasterAgentResponse {
    const parsed = this.parse(command);

    if (parsed.intent === "list_agents") {
      return {
        message: `You currently have ${this.agents.length} registered agents: ${this.agents.map((agent) => agent.name).join(", ")}.`,
        parsedIntent: parsed.intent,
        routedAgentId: parsed.assignedAgentId,
        agents: this.agents
      };
    }

    if (parsed.intent === "show_agent_org_chart") {
      return {
        message: "Here is the current agent organizational chart.",
        parsedIntent: parsed.intent,
        routedAgentId: parsed.assignedAgentId,
        orgChart: buildAgentOrgChart(this.agents)
      };
    }

    return {
      message: `I parsed this as ${parsed.intent} and routed it to ${parsed.assignedAgentId}.`,
      parsedIntent: parsed.intent,
      routedAgentId: parsed.assignedAgentId
    };
  }

  private task(
    rawCommand: string,
    intent: ParsedTask["intent"],
    assignedAgentId: string,
    confidence: number,
    requiresConfirmation: boolean,
    entities: ParsedTask["entities"] = {}
  ): ParsedTask {
    return {
      rawCommand,
      intent,
      assignedAgentId,
      confidence,
      requiresConfirmation,
      entities
    };
  }
}

export const masterAgent = new MasterAgent();

// ---------------------------------------------------------------------------
// Command Center intent helpers
// ---------------------------------------------------------------------------

const LAUNCH_VERBS = ["open", "launch", "start", "run", "fire up"];

const AI_SYSTEMS: Record<string, string> = {
  claude: "claude",
  chatgpt: "chatgpt",
  "chat gpt": "chatgpt",
  gpt: "chatgpt",
  copilot: "copilot",
  gemini: "gemini",
  perplexity: "perplexity"
};

const APP_KEYWORDS: Record<string, string> = {
  outlook: "outlook",
  word: "word",
  winword: "word",
  excel: "excel",
  powerpoint: "powerpoint",
  "power point": "powerpoint",
  teams: "teams",
  onenote: "onenote",
  explorer: "explorer",
  "file explorer": "explorer",
  terminal: "terminal",
  settings: "settings",
  calculator: "calc",
  calc: "calc",
  notepad: "notepad",
  "snipping": "snip",
  chrome: "chrome",
  edge: "edge",
  "vs code": "vscode",
  "vscode": "vscode"
};

function detectAiSystem(normalized: string): string | undefined {
  const wantsAi =
    normalized.includes("ask ") ||
    LAUNCH_VERBS.some((verb) => normalized.includes(verb)) ||
    normalized.includes("prompt");
  for (const [keyword, id] of Object.entries(AI_SYSTEMS)) {
    if (normalized.includes(keyword) && (wantsAi || normalized.startsWith(keyword))) {
      return id;
    }
  }
  return undefined;
}

function detectApp(normalized: string): string | undefined {
  // Prefer the longest matching keyword so "file explorer" beats "explorer".
  const matches = Object.keys(APP_KEYWORDS)
    .filter((keyword) => normalized.includes(keyword))
    .sort((a, b) => b.length - a.length);
  return matches.length ? APP_KEYWORDS[matches[0]] : undefined;
}

function extractTaskTitle(command: string, normalized: string): string | undefined {
  const patterns = [
    /^\s*(?:add(?:\s+a)?\s+task|new task|task)\s*[:\-]?\s*(.+)$/i,
    /^\s*(?:todo|to-do)\s*[:\-]?\s*(.+)$/i,
    /^\s*remind me to\s+(.+)$/i
  ];
  for (const pattern of patterns) {
    const match = command.match(pattern);
    if (match && match[1].trim()) return match[1].trim();
  }
  void normalized;
  return undefined;
}

function extractNoteBody(command: string, normalized: string): string | undefined {
  const patterns = [
    /^\s*(?:add(?:\s+a)?\s+note|new note|note|jot)\s*[:\-]?\s*(.+)$/i,
    /^\s*(?:take a note|make a note)\s*[:\-]?\s*(.+)$/i,
    /^\s*remember that\s+(.+)$/i
  ];
  for (const pattern of patterns) {
    const match = command.match(pattern);
    if (match && match[1].trim()) return match[1].trim();
  }
  void normalized;
  return undefined;
}

function extractWebSearch(command: string, normalized: string): string | undefined {
  if (!/(search the web|google|look up|web search|search online)/i.test(normalized)) return undefined;
  const match = command.match(
    /(?:search the web for|google(?: for)?|look up|web search(?: for)?|search online for)\s+(.+)$/i
  );
  return match && match[1].trim() ? match[1].trim() : undefined;
}

function extractUrl(command: string): string | undefined {
  const explicit = command.match(/\bhttps?:\/\/\S+/i);
  if (explicit) return explicit[0];
  // "open github.com" / "go to drive.google.com/foo"
  const domain = command.match(
    /\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|gov|edu|co|dev|app)(?:\/\S*)?)\b/i
  );
  return domain ? domain[1] : undefined;
}
