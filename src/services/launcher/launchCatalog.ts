import type { LaunchTarget, SearchEngine } from "../../types";

/**
 * Curated launch catalog. Targets are well-known Windows commands / protocols
 * and real public URLs only. Local-app launches are best-effort: they open the
 * app if it is installed and on PATH or registered as a protocol.
 *
 * Email intentionally launches the New Outlook *desktop* app (per Ethan's
 * policy of never using Outlook on the web), not an outlook.com URL.
 */
export const launchCatalog: LaunchTarget[] = [
  // --- Microsoft 365 desktop apps ---
  { id: "outlook", label: "Outlook", kind: "app", target: "outlook", category: "Microsoft 365", icon: "Mail", accent: "#0F6CBD", description: "New Outlook desktop app" },
  { id: "word", label: "Word", kind: "app", target: "winword", category: "Microsoft 365", icon: "FileText", accent: "#2B579A" },
  { id: "excel", label: "Excel", kind: "app", target: "excel", category: "Microsoft 365", icon: "Table", accent: "#217346" },
  { id: "powerpoint", label: "PowerPoint", kind: "app", target: "powerpnt", category: "Microsoft 365", icon: "Presentation", accent: "#C43E1C" },
  { id: "teams", label: "Teams", kind: "app", target: "msteams:", category: "Microsoft 365", icon: "Users", accent: "#5059C9", description: "Opens Microsoft Teams if installed" },
  { id: "onenote", label: "OneNote", kind: "app", target: "onenote:", category: "Microsoft 365", icon: "Notebook", accent: "#7719AA" },

  // --- Windows system ---
  { id: "explorer", label: "File Explorer", kind: "app", target: "explorer", category: "Windows", icon: "FolderOpen", accent: "#FFB900" },
  { id: "terminal", label: "Terminal", kind: "app", target: "wt", category: "Windows", icon: "TerminalSquare", accent: "#4D4D4D", description: "Windows Terminal (falls back to PowerShell)" },
  { id: "settings", label: "Settings", kind: "app", target: "ms-settings:", category: "Windows", icon: "Settings", accent: "#4D4D4D" },
  { id: "calc", label: "Calculator", kind: "app", target: "calc", category: "Windows", icon: "Calculator", accent: "#4D4D4D" },
  { id: "notepad", label: "Notepad", kind: "app", target: "notepad", category: "Windows", icon: "PenLine", accent: "#4D4D4D" },
  { id: "snip", label: "Snipping Tool", kind: "app", target: "ms-screenclip:", category: "Windows", icon: "Scissors", accent: "#4D4D4D", description: "Screen capture" },

  // --- Browsers & dev ---
  { id: "chrome", label: "Chrome", kind: "app", target: "chrome", category: "Browsers & Dev", icon: "Chrome", accent: "#EA4335" },
  { id: "edge", label: "Edge", kind: "app", target: "msedge", category: "Browsers & Dev", icon: "Globe", accent: "#0C70C2" },
  { id: "vscode", label: "VS Code", kind: "app", target: "code", category: "Browsers & Dev", icon: "Code2", accent: "#007ACC", description: "Opens if 'code' is on PATH" },

  // --- AI systems (open in default browser) ---
  { id: "claude", label: "Claude", kind: "ai", target: "https://claude.ai", category: "AI Systems", icon: "Sparkles", accent: "#D97757" },
  { id: "chatgpt", label: "OpenAI ChatGPT", kind: "ai", target: "https://chatgpt.com", promptUrl: "https://chatgpt.com/?q={q}", category: "AI Systems", icon: "Bot", accent: "#10A37F" },
  { id: "copilot", label: "Copilot", kind: "ai", target: "https://copilot.microsoft.com", category: "AI Systems", icon: "BrainCircuit", accent: "#0C70C2" },
  { id: "gemini", label: "Gemini", kind: "ai", target: "https://gemini.google.com", category: "AI Systems", icon: "Stars", accent: "#8E44EC" },
  { id: "perplexity", label: "Perplexity", kind: "ai", target: "https://www.perplexity.ai", promptUrl: "https://www.perplexity.ai/search?q={q}", category: "AI Systems", icon: "Search", accent: "#20808D" },

  // --- Web shortcuts (open in default browser) ---
  { id: "m365", label: "Microsoft 365", kind: "url", target: "https://www.office.com", category: "Web", icon: "LayoutGrid", accent: "#D83B01" },
  { id: "google", label: "Google", kind: "url", target: "https://www.google.com", category: "Web", icon: "Globe", accent: "#4285F4" },
  { id: "gdrive", label: "Google Drive", kind: "url", target: "https://drive.google.com", category: "Web", icon: "HardDrive", accent: "#1FA463" },
  { id: "github", label: "GitHub", kind: "url", target: "https://github.com", category: "Web", icon: "Github", accent: "#24292F" },
  { id: "youtube", label: "YouTube", kind: "url", target: "https://www.youtube.com", category: "Web", icon: "Youtube", accent: "#FF0000" }
];

export const searchEngines: SearchEngine[] = [
  { id: "google", label: "Google", urlPrefix: "https://www.google.com/search?q=" },
  { id: "bing", label: "Bing", urlPrefix: "https://www.bing.com/search?q=" },
  { id: "duckduckgo", label: "DuckDuckGo", urlPrefix: "https://duckduckgo.com/?q=" },
  { id: "perplexity", label: "Perplexity", urlPrefix: "https://www.perplexity.ai/search?q=" }
];

export function catalogCategories(): string[] {
  const seen: string[] = [];
  for (const item of launchCatalog) {
    if (!seen.includes(item.category)) seen.push(item.category);
  }
  return seen;
}

export function findLaunchTarget(id: string): LaunchTarget | undefined {
  return launchCatalog.find((item) => item.id === id);
}

/** Normalize a free-typed value into a launchable URL (adds https:// when missing). */
export function normalizeUrl(value: string): string {
  const trimmed = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /^[a-z-]+:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function buildSearchUrl(engineId: string, query: string): string {
  const engine = searchEngines.find((item) => item.id === engineId) ?? searchEngines[0];
  return `${engine.urlPrefix}${encodeURIComponent(query)}`;
}
