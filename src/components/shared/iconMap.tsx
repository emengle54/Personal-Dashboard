import type { LucideIcon } from "lucide-react";
import {
  Bot,
  BrainCircuit,
  Calculator,
  Chrome,
  Code2,
  FileText,
  FolderOpen,
  Github,
  Globe,
  HardDrive,
  LayoutGrid,
  Mail,
  Notebook,
  PenLine,
  Presentation,
  Rocket,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Stars,
  Table,
  TerminalSquare,
  Users,
  Youtube
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  Bot,
  BrainCircuit,
  Calculator,
  Chrome,
  Code2,
  FileText,
  FolderOpen,
  Github,
  Globe,
  HardDrive,
  LayoutGrid,
  Mail,
  Notebook,
  PenLine,
  Presentation,
  Rocket,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Stars,
  Table,
  TerminalSquare,
  Users,
  Youtube
};

export function LaunchIcon({ name, size = 20, color }: { name?: string; size?: number; color?: string }) {
  const Icon = (name && ICONS[name]) || Rocket;
  return <Icon size={size} color={color} />;
}
