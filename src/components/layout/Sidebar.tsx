import { CheckSquare, Files, Home, Mail, Search, Settings, Sparkles } from "lucide-react";

export type ViewKey =
  | "home"
  | "email"
  | "files"
  | "workspace"
  | "aihub"
  | "search"
  | "settings";

interface SidebarProps {
  activeView: ViewKey;
  onChangeView: (view: ViewKey) => void;
}

const navItems = [
  { key: "home" as const, label: "Today", icon: Home },
  { key: "email" as const, label: "Email", icon: Mail },
  { key: "files" as const, label: "Files", icon: Files },
  { key: "workspace" as const, label: "Workspace", icon: CheckSquare },
  { key: "aihub" as const, label: "AI Hub", icon: Sparkles },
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
