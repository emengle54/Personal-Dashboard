import type { AgentDefinition } from "../../types";

export const taskPlaceholderAgent: AgentDefinition = {
  id: "task-agent",
  name: "Tasks & Notes Agent",
  type: "sub-agent",
  description: "A local, SQLite-backed work queue and quick-notes capture. Add tasks and notes by command, the palette, or the Workspace view.",
  supportedIntents: ["add_task", "add_note"],
  availableTools: [
    {
      name: "create_task",
      description: "Add a task to the local work queue.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["local_database_write"]
    },
    {
      name: "create_note",
      description: "Capture a quick note locally.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["local_database_write"]
    }
  ],
  permissions: ["local_database_read", "local_database_write"],
  status: "active",
  lastActiveAt: new Date().toISOString(),
  roadmap: ["Extract tasks from files/email", "Due-date reminders", "Cross-agent task orchestration"]
};
