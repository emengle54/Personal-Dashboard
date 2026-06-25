import { Bot, Command, DatabaseZap, RefreshCw, Search, SendHorizontal } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import type { DashboardState } from "../../types";

interface TopBarProps {
  state: DashboardState;
  onCommand: (command: string) => Promise<void>;
  onSearch: (query: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenPalette: () => void;
}

export function TopBar({ state, onCommand, onSearch, onRefresh, onOpenPalette }: TopBarProps) {
  const [command, setCommand] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  async function submitCommand(event: FormEvent) {
    event.preventDefault();
    if (!command.trim()) return;
    setBusy(true);
    try {
      await onCommand(command.trim());
      setCommand("");
    } finally {
      setBusy(false);
    }
  }

  async function submitSearch(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await onSearch(query.trim());
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const trimmed = query.trim();
    const timer = window.setTimeout(() => {
      if (trimmed.length === 0 || trimmed.length >= 2) {
        void onSearch(trimmed);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query, onSearch]);

  return (
    <header className="topbar">
      <form className="command-bar" onSubmit={submitCommand}>
        <Bot size={18} />
        <input
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          placeholder="Talk to the Master Agent..."
          aria-label="Master Agent command"
        />
        <button className="icon-button primary" type="submit" aria-label="Send command" disabled={busy}>
          <SendHorizontal size={17} />
        </button>
      </form>

      <form className="search-bar" onSubmit={submitSearch}>
        <Search size={17} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search files, actions, agents..." aria-label="Search dashboard" />
        <button className="icon-button" type="submit" aria-label="Run dashboard search" disabled={busy}>
          <Search size={16} />
        </button>
      </form>

      <div className="topbar-status">
        <button type="button" className="command-trigger" onClick={onOpenPalette} aria-label="Open command palette">
          <Command size={15} />
          <span>Command</span>
          <kbd>Ctrl K</kbd>
        </button>
        <span className={`status-pill ${state.status}`}>
          <DatabaseZap size={15} />
          {state.status}
        </span>
        <span className="last-updated">Updated {formatTime(state.lastUpdated)}</span>
        <button className="icon-button" type="button" onClick={() => void onRefresh()} aria-label="Refresh dashboard">
          <RefreshCw size={16} />
        </button>
      </div>
    </header>
  );
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "just now";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
}
