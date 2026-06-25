# Architecture

The dashboard is split into a React/TypeScript agent layer and a Tauri/Rust local system layer.

## Master Agent

The Master Agent is implemented in `src/agents/master`. It parses user commands, routes file-related work to the File Finder and Organizer Agent, returns registry/org-chart answers locally, and preserves the boundary for future sub-agents.

## Agent Registry

The registry lives in `src/agents/master/registry.ts` and is mirrored into SQLite by the Tauri backend. Every agent has an id, name, type, description, supported intents, tools, permissions, status, and last-active timestamp.

## File Finder and Organizer Agent

The File Agent is implemented in `src/agents/file-finder-organizer` with supporting services under `src/services`. Desktop-only file IO, SQLite writes, and native watchers live in `src-tauri/src/main.rs`.

## Local Update Loop

The React dashboard polls `get_dashboard_state` every 7 seconds. Routine updates come from SQLite, local rules, native file watchers, and local indexes. External AI calls are intentionally absent from Phase 1.

## Confirmation Boundary

Sensitive actions create pending `action_log` and `user_confirmations` rows. Rename execution only happens through `resolve_confirmation` after the user confirms in the modal.

## Balanced Safety Mode

The dashboard is designed to stay useful while preventing accidental file damage.

- Read-only indexing, search, classification, naming checks, version checks, and cleanup suggestions can run routinely.
- File mutations are proposed actions until the user confirms.
- Rename and archive actions run backup-before-mutation when enabled.
- Old-file cleanup starts as review/archive, not deletion.
- Delete is disabled by default.
- Bulk changes are dry-run only by default.
