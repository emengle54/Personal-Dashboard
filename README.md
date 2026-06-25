# Master Agent Dashboard

Local-first desktop dashboard for a Master Agent and modular sub-agents — a one-stop command center for files, email, AI systems, app/URL launching, and a personal work queue. Phase 1 implements the Master Agent, registry/org chart, File Finder and Organizer Agent, SQLite schema, folder indexing, filesystem watching, local search, previews, naming/versioning suggestions, audit logging, and confirmation-gated rename proposals. Phase 2 adds an Email Agent (desktop Outlook via COM) and the **Command Center**: a Launcher, an AI Hub, a Tasks & Notes workspace, and a global Ctrl/⌘+K command palette.

## Command Center (Phase 2)

- **Launcher** — open local apps (Outlook, Word, Excel, PowerPoint, Teams, OneNote, File Explorer, Terminal, VS Code, browsers, system tools), open any URL, or run a web search. Every launch is recorded in the audit log and `launch_history`.
- **AI Hub** — one-click into Claude, ChatGPT, Copilot, Gemini, or Perplexity, plus a prompt composer that packages the selected file/context and copies a ready prompt to the clipboard.
- **Workspace** — a persistent, SQLite-backed task queue (priority, in-progress, done) and quick notes (pin/delete). Falls back to `localStorage` in the browser preview.
- **Command palette (Ctrl/⌘+K)** — one place to navigate, launch apps/URLs, run web searches, add tasks/notes, or run a free-text Master Agent command.
- **Smarter routing** — the Master Agent now understands natural language like "open excel", "ask claude to…", "add task: …", "note: …", "search the web for …", and "open github.com", in addition to file search.

## What Works In Phase 1

- Tauri + React + TypeScript desktop app structure.
- Live dashboard UI that refreshes every 7 seconds.
- Master Agent command bar and local routing.
- Agent registry with active File Agent and future placeholders.
- SQLite database created locally by the Tauri backend.
- Folder indexing for PDF, DOCX, PPTX, XLSX, CSV, TXT, MD, and image metadata.
- Native filesystem watcher using `notify`.
- Local filename, metadata, tag, department, and extracted-text search.
- Basic previews for text/markdown/CSV and Office XML text where practical.
- Rule-based department classification, AI tagging, cross-functional flags.
- Structured rename suggestions and V01/V02 version suggestions.
- Duplicate detection by content hash.
- Audit trail and explicit confirmation modal before rename execution.
- Balanced Safety Mode with backup-before-mutation, dry-run bulk actions, delete disabled by default, old-file cleanup review, and naming/versioning monitors.
- Standard file-name generator for creating new `.md`, `.txt`, and `.csv` work files with confirmation.
- Outlook Email Agent for syncing the desktop mailbox, preparing confirmed drafts, and recording local sent summaries. Note: `create_outlook_draft` and `send_outlook_draft` drive the **New Outlook desktop app via COM automation** (not the web), and `send_outlook_draft` calls `MailItem.Send()` directly — both are gated behind `confirmed_by_user`, so nothing is created or sent without explicit confirmation.

## Requirements

- Node.js 20+.
- Rust toolchain for the desktop app: install from [rustup.rs](https://rustup.rs/), then restart the terminal so `cargo` is on PATH.
- Windows WebView2 runtime, normally already present on current Windows systems.

This machine has Node/npm, Rust/Cargo, and the Microsoft Visual Studio 2022 C++ Build Tools available, so both the browser preview and the Tauri desktop build compile. Build the Rust backend with `CARGO_TARGET_DIR` pointed at a local (non-OneDrive) folder — `npm run desktop:dev` already does this automatically by targeting a temp directory, which avoids OneDrive file-lock errors in `target/`.

## Run Locally

```powershell
cd "C:\Users\EthanMengle\OneDrive - Lenz Therapeutics\Desktop\Dashboard\master-agent-dashboard"
npm install
npm test
npm run build
```

Browser preview:

```powershell
npm run preview:index
npm run dev
```

`npm run preview:index` creates a read-only browser-preview snapshot from the current pilot folders. It reads metadata only and excludes dependency/build/cache folders.

Desktop app after Rust is installed:

```powershell
npm run desktop:dev
```

## Data Location

The desktop backend stores SQLite data under the Tauri app data directory as `dashboard.sqlite`. No cloud service or external AI call is required for Phase 1.

## Sensitive Actions

The app never silently renames, moves, deletes, edits, archives, marks final, creates folders, creates versions, sends emails, or applies bulk changes.

Current behavior:

- Indexing and monitoring are allowed without confirmation because they are read-only.
- Rename, archive, and standard file creation create pending actions first.
- Confirmed rename/archive actions copy the original into a `.master-agent-backups` folder unless backups are disabled.
- Delete is disabled by default; cleanup uses archive review first.
- Bulk actions are dry-run only by default.
- Nonstandard names and missing versions are flagged automatically.
- Office file creation is intentionally not faked; Phase 1 creates safe text/Markdown/CSV starters only.

## Useful Commands

```powershell
npm test
npm run build
npm run dev
npm run desktop:dev
npm run desktop:build
```

## Project Notes

- Codex is the coding assistant building this project.
- Kodex is a future app/connector placeholder inside the dashboard.
- AI is both a standalone department/workstream and a cross-functional tag.
