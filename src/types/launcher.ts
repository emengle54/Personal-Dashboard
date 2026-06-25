export type LaunchKind = "app" | "url" | "search" | "ai" | "file";

export interface LaunchTarget {
  id: string;
  label: string;
  kind: LaunchKind;
  /** Program name, protocol, or URL handed to the shell. */
  target: string;
  /** Optional second argument (e.g. a URL passed to a specific browser). */
  arg?: string;
  description?: string;
  /** lucide-react icon name, resolved in the component. */
  icon?: string;
  category: string;
  accent?: string;
  /**
   * For AI systems that accept a prompt via the URL, a pattern with a {q}
   * placeholder (e.g. "https://chatgpt.com/?q={q}"). When set, the AI Hub can
   * actually load the prompt instead of only copying it to the clipboard.
   */
  promptUrl?: string;
}

export interface LaunchResult {
  ok: boolean;
  kind: string;
  label: string;
  target: string;
  message: string;
}

export interface SearchEngine {
  id: string;
  label: string;
  /** Query URL prefix; the encoded query is appended. */
  urlPrefix: string;
}
