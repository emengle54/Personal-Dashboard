import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bot,
  BrainCircuit,
  Building2,
  CheckSquare,
  CornerDownLeft,
  Files,
  Globe,
  HeartPulse,
  Home,
  Inbox,
  ListChecks,
  Mail,
  Rocket,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Target,
  Terminal
} from "lucide-react";
import { launchCatalog, normalizeUrl } from "../../services/launcher/launchCatalog";
import { LaunchIcon } from "../shared/iconMap";
import type { LaunchTarget } from "../../types";
import type { ViewKey } from "../layout/Sidebar";

interface CommandItem {
  id: string;
  label: string;
  hint: string;
  group: string;
  icon: JSX.Element;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: ViewKey) => void;
  onRunCommand: (text: string) => void;
  onLaunch: (target: LaunchTarget) => void;
  onOpenUrl: (url: string) => void;
  onWebSearch: (query: string) => void;
  onAddTask: (title: string) => void;
  onAddNote: (body: string) => void;
}

const NAV: { view: ViewKey; label: string; icon: JSX.Element }[] = [
  { view: "home", label: "Today Command Center", icon: <Home size={16} /> },
  { view: "inbox", label: "Unified Inbox", icon: <Inbox size={16} /> },
  { view: "sprint", label: "Review Sprint Mode", icon: <Target size={16} /> },
  { view: "launcher", label: "Launcher", icon: <Rocket size={16} /> },
  { view: "aihub", label: "AI Hub", icon: <Sparkles size={16} /> },
  { view: "workspace", label: "Workspace (Tasks & Notes)", icon: <CheckSquare size={16} /> },
  { view: "files", label: "Files", icon: <Files size={16} /> },
  { view: "review", label: "Review queue", icon: <ListChecks size={16} /> },
  { view: "email", label: "Email", icon: <Mail size={16} /> },
  { view: "agents", label: "Agents", icon: <Bot size={16} /> },
  { view: "departments", label: "Departments", icon: <Building2 size={16} /> },
  { view: "ai", label: "AI Work", icon: <BrainCircuit size={16} /> },
  { view: "activity", label: "Activity log", icon: <Activity size={16} /> },
  { view: "health", label: "Health diagnostics", icon: <HeartPulse size={16} /> },
  { view: "settings", label: "Settings", icon: <Settings size={16} /> }
];

function looksLikeUrl(value: string): boolean {
  return /\bhttps?:\/\//i.test(value) || /\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|gov|edu|co|dev|app)\b/i.test(value);
}

export function CommandPalette({
  isOpen,
  onClose,
  onNavigate,
  onRunCommand,
  onLaunch,
  onOpenUrl,
  onWebSearch,
  onAddTask,
  onAddNote
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setActive(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [isOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const trimmed = query.trim();
    const run = (fn: () => void) => () => {
      fn();
      onClose();
    };

    const dynamic: CommandItem[] = [];
    if (trimmed) {
      dynamic.push({
        id: "run",
        label: `Run command: “${trimmed}”`,
        hint: "Master Agent",
        group: "Actions",
        icon: <Terminal size={16} />,
        run: run(() => onRunCommand(trimmed))
      });
      dynamic.push({
        id: "task",
        label: `Add task: “${trimmed}”`,
        hint: "Tasks",
        group: "Actions",
        icon: <CheckSquare size={16} />,
        run: run(() => onAddTask(trimmed))
      });
      dynamic.push({
        id: "note",
        label: `Add note: “${trimmed}”`,
        hint: "Notes",
        group: "Actions",
        icon: <StickyNote size={16} />,
        run: run(() => onAddNote(trimmed))
      });
      if (looksLikeUrl(trimmed)) {
        dynamic.push({
          id: "url",
          label: `Open ${normalizeUrl(trimmed)}`,
          hint: "Browser",
          group: "Actions",
          icon: <Globe size={16} />,
          run: run(() => onOpenUrl(trimmed))
        });
      }
      dynamic.push({
        id: "websearch",
        label: `Search the web for “${trimmed}”`,
        hint: "Web",
        group: "Actions",
        icon: <Search size={16} />,
        run: run(() => onWebSearch(trimmed))
      });
    }

    const nav: CommandItem[] = NAV.map((entry) => ({
      id: `nav-${entry.view}`,
      label: `Go to ${entry.label}`,
      hint: "Navigate",
      group: "Navigate",
      icon: entry.icon,
      run: run(() => onNavigate(entry.view))
    }));

    const launches: CommandItem[] = launchCatalog.map((target) => ({
      id: `launch-${target.id}`,
      label: `Open ${target.label}`,
      hint: target.category,
      group: "Launch",
      icon: <LaunchIcon name={target.icon} size={16} />,
      run: run(() => onLaunch(target))
    }));

    const all = [...dynamic, ...nav, ...launches];
    if (!trimmed) return all;
    const q = trimmed.toLowerCase();
    return all.filter(
      (item) => item.id.startsWith("run") || item.id === "task" || item.id === "note" || item.id === "websearch" || item.id === "url" || item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q)
    ).sort((a, b) => commandRank(a, q) - commandRank(b, q));
  }, [query, onClose, onNavigate, onRunCommand, onLaunch, onOpenUrl, onWebSearch, onAddTask, onAddNote]);

  useEffect(() => {
    if (active >= items.length) setActive(0);
  }, [items.length, active]);

  if (!isOpen) return null;

  return (
    <div className="palette-overlay" onClick={onClose} role="presentation">
      <div className="palette" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="Command palette">
        <div className="palette-input">
          <Search size={18} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="Type a command, app, URL, task… (Esc to close)"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((prev) => Math.min(prev + 1, items.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((prev) => Math.max(prev - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                items[active]?.run();
              } else if (event.key === "Escape") {
                onClose();
              }
            }}
          />
          <kbd>Ctrl K</kbd>
        </div>
        <ul className="palette-list" ref={listRef}>
          {items.map((item, index) => (
            <li
              key={item.id}
              className={index === active ? "palette-item active" : "palette-item"}
              onMouseEnter={() => setActive(index)}
              onClick={() => item.run()}
            >
              <span className="palette-item-icon">{item.icon}</span>
              <span className="palette-item-label">{item.label}</span>
              <span className="palette-item-hint">{item.hint}</span>
              {index === active && <CornerDownLeft size={14} className="palette-enter" />}
            </li>
          ))}
          {items.length === 0 && <li className="palette-empty">No matches.</li>}
        </ul>
      </div>
    </div>
  );
}

function commandRank(item: CommandItem, query: string): number {
  const label = item.label.toLowerCase();
  if (item.group === "Navigate" && (label === `go to ${query}` || label.endsWith(` ${query}`))) return 0;
  if (item.group === "Launch" && (label === `open ${query}` || label.endsWith(` ${query}`))) return 1;
  if (label.startsWith(`go to ${query}`) || label.startsWith(`open ${query}`)) return 2;
  if (item.id === "run") return 3;
  if (item.id === "task" || item.id === "note" || item.id === "url" || item.id === "websearch") return 4;
  return 5;
}
