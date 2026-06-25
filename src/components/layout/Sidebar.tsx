import { Activity, Bot, BrainCircuit, Building2, CheckSquare, Files, HeartPulse, Home, Inbox, ListChecks, Mail, Rocket, Search, Settings, Sparkles, Target } from "lucide-react";

export type ViewKey =
  | "home"
  | "inbox"
  | "sprint"
  | "launcher"
  | "aihub"
  | "workspace"
  | "files"
  | "review"
  | "search"
  | "agents"
  | "email"
  | "departments"
  | "ai"
  | "activity"
  | "health"
  | "settings";

interface SidebarProps {
  activeView: ViewKey;
  onChangeView: (view: ViewKey) => void;
}

const navItems = [
  { key: "home" as const, label: "Today", icon: Home },
  { key: "inbox" as const, label: "Inbox", icon: Inbox },
  { key: "sprint" as const, label: "Sprint", icon: Target },
  { key: "launcher" as const, label: "Launcher", icon: Rocket },
  { key: "aihub" as const, label: "AI Hub", icon: Sparkles },
  { key: "workspace" as const, label: "Workspace", icon: CheckSquare },
  { key: "files" as const, label: "Files", icon: Files },
  { key: "review" as const, label: "Review", icon: ListChecks },
  { key: "email" as const, label: "Email", icon: Mail },
  { key: "agents" as const, label: "Agents", icon: Bot },
  { key: "departments" as const, label: "Departments", icon: Building2 },
  { key: "ai" as const, label: "AI Work", icon: BrainCircuit },
  { key: "activity" as const, label: "Activity Log", icon: Activity },
  { key: "health" as const, label: "Health", icon: HeartPulse },
  { key: "settings" as const, label: "Settings", icon: Settings }
];

export function Sidebar({ activeView, onChangeView }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <Sparkles size={22} />
        <div>
          <strong>Master Agent</strong>
          <span>Local Dashboard</span>
        </div>
      </div>
      <nav className="nav-list" aria-label="Primary">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              type="button"
              key={item.key}
              className={activeView === item.key ? "nav-item active" : "nav-item"}
              onClick={() => onChangeView(item.key)}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="sidebar-search-note">
        <Search size={16} />
        <span>Local indexed search first. AI only when asked.</span>
      </div>
    </aside>
  );
}
