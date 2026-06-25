# Agent Registry

## Active Agents

- `master-agent`: central orchestrator for routing, context, org chart, dashboard state, audit logging, and confirmations.
- `file-finder-organizer-agent`: indexes, watches, searches, previews, classifies, names, versions, and safely organizes local files.

## Placeholder Agents

- `email-agent`
- `browser-agent`
- `claude-agent`
- `kodex-agent`
- `local-app-launcher-agent`
- `task-agent`

Kodex is intentionally modeled as a future app/connector. It is not Codex, the coding assistant.

## Required Registry Fields

Each registered agent carries:

- `id`
- `name`
- `description`
- `supportedIntents`
- `availableTools`
- `permissions`
- `status`
- `lastActiveAt`
