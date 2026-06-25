import { useState } from "react";
import { Check, Clipboard, ArrowUpRight, Info } from "lucide-react";
import { launchCatalog } from "../../services/launcher/launchCatalog";
import { LaunchIcon } from "../shared/iconMap";
import type { FileRecord, LaunchResult, LaunchTarget } from "../../types";

interface AiHubViewProps {
  selectedFile?: FileRecord;
  onLaunch: (target: LaunchTarget) => Promise<LaunchResult | void> | void;
  onOpenUrl: (url: string) => Promise<LaunchResult | void> | void;
}

const PROMPT_TEMPLATES = [
  { id: "summarize", label: "Summarize", text: "Summarize the following clearly and concisely, with the key takeaways as bullet points:\n\n" },
  { id: "draft", label: "Draft a reply", text: "Draft a professional, concise, friendly reply to the following:\n\n" },
  { id: "explain", label: "Explain simply", text: "Explain the following in plain language for a non-expert:\n\n" },
  { id: "action", label: "Extract actions", text: "Extract every action item, owner, and due date from the following:\n\n" }
];

export function AiHubView({ selectedFile, onLaunch, onOpenUrl }: AiHubViewProps) {
  const aiTargets = launchCatalog.filter((item) => item.kind === "ai");
  const [prompt, setPrompt] = useState("");
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string>();

  // Wrap the text the user already typed with the template instruction.
  function applyTemplate(text: string) {
    const existing = prompt.trim();
    const context = !existing && selectedFile ? `[Context: ${selectedFile.currentName}]` : "";
    setPrompt(`${text}${existing || context}`);
  }

  async function copyToClipboard(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      return true;
    } catch {
      return false;
    }
  }

  // If the AI accepts a prompt in the URL, load it directly. Otherwise copy the
  // prompt to the clipboard, open the AI, and tell the user to paste.
  async function sendTo(target: LaunchTarget) {
    const text = prompt.trim();
    if (text && target.promptUrl) {
      const url = target.promptUrl.replace("{q}", encodeURIComponent(text));
      await onOpenUrl(url);
      setStatus(`Loaded your prompt straight into ${target.label}.`);
      return;
    }
    if (text) {
      const ok = await copyToClipboard();
      await onLaunch(target);
      setStatus(
        ok
          ? `${target.label} can't accept a prompt from a link, so it's copied to your clipboard — press Ctrl+V to paste it in.`
          : `Opened ${target.label}. (Couldn't access the clipboard — copy your prompt manually.)`
      );
      return;
    }
    await onLaunch(target);
    setStatus(`Opened ${target.label}. Type a prompt here first to send it along.`);
  }

  const preferred = aiTargets.find((target) => target.promptUrl) ?? aiTargets[0];

  return (
    <div className="view ai-hub-view">
      <header className="view-header">
        <div>
          <h1>AI Hub</h1>
          <p>Write a prompt, polish it with a template, and send it to an AI. ChatGPT and Perplexity load it automatically; the others open with your prompt copied, ready to paste.</p>
        </div>
      </header>

      <section className="launcher-section">
        <h2>AI systems</h2>
        <div className="tile-grid">
          {aiTargets.map((item) => (
            <button key={item.id} type="button" className="launch-tile" onClick={() => void sendTo(item)}>
              <span className="launch-tile-icon" style={{ background: item.accent ?? "#475569" }}>
                <LaunchIcon name={item.icon} size={22} color="#fff" />
              </span>
              <span className="launch-tile-label">{item.label}</span>
              <span className="launch-tile-desc">
                {prompt.trim() ? (item.promptUrl ? "Open + load prompt" : "Open + copy prompt") : "Open"}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="launcher-section">
        <h2>Prompt composer</h2>
        <p className="composer-help">
          <Info size={14} /> Type your prompt, then click a template to wrap it with a good instruction — or just write the whole thing yourself.
        </p>
        <div className="prompt-templates">
          {PROMPT_TEMPLATES.map((template) => (
            <button key={template.id} type="button" className="chip-btn" onClick={() => applyTemplate(template.text)}>
              {template.label}
            </button>
          ))}
        </div>
        <textarea
          className="prompt-composer"
          value={prompt}
          placeholder="Write or build a prompt here, then click an AI system above (or the button below) to send it…"
          onChange={(event) => setPrompt(event.target.value)}
          rows={8}
        />
        <div className="prompt-actions">
          <button type="button" className="secondary-btn" onClick={() => void copyToClipboard()} disabled={!prompt.trim()}>
            {copied ? <Check size={16} /> : <Clipboard size={16} />} {copied ? "Copied" : "Copy prompt"}
          </button>
          {preferred && (
            <button type="button" className="primary-btn" onClick={() => void sendTo(preferred)} disabled={!prompt.trim()}>
              Send to {preferred.label} <ArrowUpRight size={16} />
            </button>
          )}
        </div>
        {status && <p className="composer-status">{status}</p>}
      </section>
    </div>
  );
}
