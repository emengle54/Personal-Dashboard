import type { AgentDefinition } from "../../types";

export const emailPlaceholderAgent: AgentDefinition = {
  id: "email-agent",
  name: "Email Agent",
  type: "sub-agent",
  description:
    "Outlook connector agent for mailbox search, message summaries, action extraction, confirmed drafts, and Outlook Web send handoff.",
  supportedIntents: ["search_email", "draft_email", "record_email_summary", "future_handoff"],
  availableTools: [
    {
      name: "sync_outlook_connector",
      description: "Load the Outlook connector profile and mailbox snapshot into the dashboard.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["outlook_connector_read"]
    },
    {
      name: "search_outlook_mailbox",
      description: "Search synced Outlook connector messages by sender, subject, preview, or category.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["outlook_connector_read"]
    },
    {
      name: "summarize_outlook_message",
      description: "Record a selected Outlook message summary and extracted action items on the dashboard.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["local_database_write"]
    },
    {
      name: "prepare_confirmed_draft",
      description: "Prepare a new or reply draft for Outlook handoff with explicit user confirmation required.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["user_confirmation"]
    },
    {
      name: "search_local_email_summaries",
      description: "Search locally recorded connector and handoff email summaries.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["local_database_read"]
    },
    {
      name: "record_outlook_web_summary",
      description: "Record a sent email summary after the user confirms the Outlook send really happened.",
      inputSchema: {},
      outputSchema: {},
      permissionsRequired: ["audit_log_write", "user_confirmation"]
    }
  ],
  permissions: ["outlook_connector_read", "outlook_web_manual_handoff", "local_email_summary_read", "user_confirmation"],
  status: "active",
  roadmap: ["Live Graph bridge from dashboard runtime", "Attachment inspection", "Thread-aware reply drafting", "Scheduled send with confirmation"]
};
