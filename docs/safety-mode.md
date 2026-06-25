# Safety Mode

Balanced Safety Mode keeps the dashboard functional while protecting files.

## Allowed Without Confirmation

- Read-only folder indexing.
- File watching.
- Metadata extraction.
- Search.
- Naming-standard checks.
- Version-standard checks.
- Department and AI tag suggestions.
- Duplicate and old-file detection.

## Always Confirmed

- Rename.
- Move.
- Archive.
- Delete.
- Edit.
- Folder creation.
- Standard file creation.
- Marking a file Final.
- Bulk actions.

## Backup Policy

When `backupBeforeMutation` is enabled, the backend copies the original file to `.master-agent-backups` beside the file before confirmed rename/archive actions.

## Cleanup Policy

Delete is disabled by default. Cleanup is routed through old-file review and archive proposals first, with confirmation and backup.
