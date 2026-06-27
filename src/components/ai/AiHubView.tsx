import { useState } from "react";
import { ArrowUpRight, Bot, Check, Clipboard, FileText, ListChecks, Mail, RefreshCw, ShieldCheck, Sparkles, Wand2 } from "lucide-react";
import { generateClaudeHub } from "../../app/tauriClient";
import { isClaudeReady } from "../../services/ai/claudeStatus";
import { launchCatalog } from "../../services/launcher/launchCatalog";
import { LaunchIcon } from "../shared/iconMap";
import type { ClaudeHubMode, ClaudeHubResult, FileRecord, LaunchResult, LaunchTarget, OpenAiConnectionStatus } from "../../types";

interface AiHubViewProps {
  selectedFile?: FileRecord;
  openAiStatus?: OpenAiConnectionStatus;
  onLaunch: (target: LaunchTarget) => Promise<LaunchResult | void> | void;
  onOpenUrl: (url: string) => Promise<LaunchResult | void> | void;
}

interface ClaudeAction {
  id: ClaudeHubMode;
  label: string;
  description: string;
  icon: typeof Sparkles;
  template?: string;
}

const CLAUDE_ACTIONS: ClaudeAction[] = [
  {
    id: "answer",
    label: "Claude Answer",
    description: "Direct response",
    icon: Bot
  },
  {
    id: "summarize",
    label: "Claude Summary",
    description: "Plain language",
    icon: FileText,
    template: "Summarize this in plain language and tell me what matters most:\n\n"
  },
  {
    id: "rewrite",
    label: "Claude Rewrite",
    description: "Cleaner wording",
    icon: Wand2,
    template: "Rewrite this so it is clear, concise, and professional:\n\n"
  },
  {
    id: "plan",
    label: "Claude Plan",
    description: "Steps and owners",
    icon: ListChecks,
    template: "Turn this into a practical action plan with steps, owners, deadlines, and next move:\n\n"
  },
  {
    id: "email",
    label: "Claude Email",
    description: "Ready draft",
    icon: Mail,
    template: "Draft a ready-to-send email from Ethan using only the details below:\n\n"
  },
  {
    id: "risk",
    label: "Claude Risk Check",
    description: "Gaps and risks",
    icon: ShieldCheck,
    template: "Review this for risks, gaps, missing assumptions, decisions needed, and the next step:\n\n"
  }
];

export function AiHubView({ selectedFile, openAiStatus, onLaunch, onOpenUrl }: AiHubViewProps) {
  const aiTargets = launchCatalog.filter((item) => item.kind === "ai");
  const openAiTarget = aiTargets.find((target) => target.id === "chatgpt");
  const claudeTarget = aiTargets.find((target) => target.id === "claude");
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<ClaudeHubResult>();
  const [runningMode, setRunningMode] = useState<ClaudeHubMode>();
  const [copied, setCopied] = useState<"prompt" | "result" | undefined>();
  const [status, setStatus] = useState<string>();

  const claudeReady = isClaudeReady(openAiStatus);
  const selectedContext = selectedFile
    ? [
        `Selected file: ${selectedFile.currentName}`,
        `Path: ${selectedFile.currentPath}`,
        `Department: ${selectedFile.detectedDepartment ?? "Unknown"}`,
        `Type: ${selectedFile.fileType}`,
        selectedFile.suggestedRename ? `Suggested rename: ${selectedFile.suggestedRename}` : undefined,
        selectedFile.tags.length ? `Tags: ${selectedFile.tags.map((tag) => tag.tag).join(", ")}` : undefined
      ]
        .filter(Boolean)
        .join("\n")
    : undefined;

  function applyTemplate(action: ClaudeAction) {
    const existing = prompt.trim();
    setPrompt(`${action.template ?? ""}${existing || selectedContext || ""}`);
  }

  async function copyText(kind: "prompt" | "result", text?: string): Promise<boolean> {
    if (!text?.trim()) return false;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(undefined), 1800);
      return true;
    } catch {
      return false;
    }
  }

  async function runClaude(mode: ClaudeHubMode) {
    const text = prompt.trim() || selectedContext || "";
    if (!text.trim()) {
      setStatus("Add a prompt or select a dashboard file first.");
      return;
    }
    setRunningMode(mode);
    setStatus("Claude is working...");
    try {
      const response = await generateClaudeHub(text, mode, selectedContext);
      setResult(response);
      setStatus(`Claude answered with ${response.model}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Claude AI Hub action failed.");
    } finally {
      setRunningMode(undefined);
    }
  }

  async function sendTo(target: LaunchTarget) {
    const text = prompt.trim();
    if (text && target.promptUrl) {
      const url = target.promptUrl.replace("{q}", encodeURIComponent(text));
      await onOpenUrl(url);
      setStatus(`Loaded your prompt into ${target.label}.`);
      return;
    }
    if (text) {
      const ok = await copyText("prompt", text);
      await onLaunch(target);
      setStatus(ok ? `Opened ${target.label} and copied the prompt.` : `Opened ${target.label}.`);
      return;
    }
    await onLaunch(target);
    setStatus(`Opened ${target.label}.`);
  }

  return (
    <div className="view ai-hub-view">
      <header className="view-header ai-hub-header">
        <div>
          <h1>AI Hub</h1>
          <p>{openAiStatus?.label ?? "Claude status has not loaded yet."}</p>
        </div>
        <div className={`status-pill ${claudeReady ? "ready" : "blocked"}`}>
          <Sparkles size={14} />
          {claudeReady ? "Claude API ready" : "Claude key needed"}
        </div>
      </header>

      <section className="launcher-section claude-console">
        <div className="claude-console-header">
          <div>
            <h2>Claude buttons</h2>
            <span>{selectedFile ? `Context: ${selectedFile.currentName}` : "No file context selected"}</span>
          </div>
          <button type="button" className="secondary-btn" onClick={() => setPrompt("")} disabled={!prompt.trim()}>
            <RefreshCw size={16} />
            Clear
          </button>
        </div>

        <div className="claude-action-grid">
          {CLAUDE_ACTIONS.map((action) => {
            const Icon = action.icon;
            const running = runningMode === action.id;
            return (
              <button
                key={action.id}
                type="button"
                className="claude-action-btn"
                onClick={() => void runClaude(action.id)}
                disabled={!claudeReady || Boolean(runningMode)}
                title={`Run ${action.label} through the saved Anthropic API key`}
              >
                <Icon size={18} />
                <strong>{running ? "Running..." : action.label}</strong>
                <span>{action.description}</span>
              </button>
            );
          })}
        </div>

        <div className="prompt-templates">
          {CLAUDE_ACTIONS.filter((action) => action.template).map((action) => (
            <button key={action.id} type="button" className="chip-btn" onClick={() => applyTemplate(action)}>
              Prep {action.label.replace("Claude ", "")}
            </button>
          ))}
        </div>

        <textarea
          className="prompt-composer"
          value={prompt}
          placeholder="Write the work you want Claude to do here. If a file is selected, Claude can use that dashboard context too."
          onChange={(event) => setPrompt(event.target.value)}
          rows={8}
        />

        <div className="prompt-actions">
          <button type="button" className="primary-btn" onClick={() => void runClaude("answer")} disabled={!claudeReady || Boolean(runningMode) || (!prompt.trim() && !selectedContext)}>
            <Sparkles size={16} />
            Run Claude
          </button>
          <button type="button" className="secondary-btn" onClick={() => void copyText("prompt", prompt)} disabled={!prompt.trim()}>
            {copied === "prompt" ? <Check size={16} /> : <Clipboard size={16} />}
            {copied === "prompt" ? "Copied" : "Copy prompt"}
          </button>
          {claudeTarget && (
            <button type="button" className="secondary-btn" onClick={() => void sendTo(claudeTarget)}>
              Open Claude <ArrowUpRight size={16} />
            </button>
          )}
          {openAiTarget && (
            <button type="button" className="secondary-btn" onClick={() => void sendTo(openAiTarget)}>
              OpenAI <ArrowUpRight size={16} />
            </button>
          )}
        </div>

        {status && <p className={`composer-status${status.includes("failed") || status.includes("needed") || status.includes("not configured") ? " danger" : ""}`}>{status}</p>}

        {result && (
          <div className="claude-result-panel">
            <div className="claude-result-header">
              <strong>{CLAUDE_ACTIONS.find((action) => action.id === result.mode)?.label ?? "Claude Result"}</strong>
              <span>{result.model}</span>
              <button type="button" className="secondary-btn" onClick={() => void copyText("result", result.text)}>
                {copied === "result" ? <Check size={16} /> : <Clipboard size={16} />}
                {copied === "result" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre>{result.text}</pre>
          </div>
        )}
      </section>

      <section className="launcher-section">
        <h2>External AI launchers</h2>
        <div className="tile-grid">
          {aiTargets.map((item) => (
            <button key={item.id} type="button" className="launch-tile" onClick={() => void sendTo(item)}>
              <span className="launch-tile-icon" style={{ background: item.accent ?? "#475569" }}>
                <LaunchIcon name={item.icon} size={22} color="#fff" />
              </span>
              <span className="launch-tile-label">{item.label}</span>
              <span className="launch-tile-desc">
                {item.id === "chatgpt" ? "OpenAI launcher" : prompt.trim() ? (item.promptUrl ? "Open + load prompt" : "Open + copy prompt") : "Open"}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
