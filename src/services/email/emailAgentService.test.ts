import { describe, expect, it } from "vitest";
import {
  applyOutlookMessageAction,
  createInitialEmailAgentState,
  markDraftSaved,
  prepareReplyDraft,
  recordSentTestEmail,
  searchEmailSummaries,
  searchOutlookMailbox,
  summarizeOutlookMessage,
  syncOutlookConnector,
  updateDraft,
  upsertTestDraft
} from "./emailAgentService";

describe("emailAgentService", () => {
  it("requires a recipient and confirmation before a draft is ready", () => {
    const state = createInitialEmailAgentState();
    const updated = upsertTestDraft(state, { to: "test@example.com", confirmedByUser: true });

    expect(updated.drafts[0].status).toBe("ready_to_send");
  });

  it("records and searches a sent test summary locally", () => {
    const state = upsertTestDraft(createInitialEmailAgentState(), { to: "test@example.com", confirmedByUser: true });
    const recorded = recordSentTestEmail(state);
    const searched = searchEmailSummaries(recorded, "Test");

    expect(searched.searchResults).toHaveLength(1);
    expect(searched.searchResults[0].subject).toBe("Test");
  });

  it("syncs and searches connector mailbox messages", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState());
    const searched = searchOutlookMailbox(synced, "siRNA");

    expect(synced.connectorStatus).toBe("connected");
    expect(synced.syncedMailboxMessages).toBe(3);
    expect(synced.canLoadMoreMailbox).toBe(false);
    expect(searched.mailboxSearchResults).toHaveLength(1);
    expect(searched.mailboxSearchResults[0].subject).toContain("siRNA");
  });

  it("appends Outlook mailbox pages without duplicating messages", () => {
    const first = syncOutlookConnector(createInitialEmailAgentState(), [
      {
        id: "message-1",
        subject: "First",
        from: "A",
        fromEmail: "a@example.com",
        to: ["ethan@example.com"],
        preview: "First body",
        receivedAt: "2026-05-28T12:00:00Z",
        isRead: false,
        hasAttachments: false,
        categories: []
      }
    ], { totalCount: 2, source: "outlook_desktop" });
    const second = syncOutlookConnector(first, [
      {
        id: "message-1",
        subject: "First duplicate",
        from: "A",
        fromEmail: "a@example.com",
        to: ["ethan@example.com"],
        preview: "Updated body",
        receivedAt: "2026-05-28T12:00:00Z",
        isRead: true,
        hasAttachments: false,
        categories: []
      },
      {
        id: "message-2",
        subject: "Second",
        from: "B",
        fromEmail: "b@example.com",
        to: ["ethan@example.com"],
        preview: "Second body",
        receivedAt: "2026-05-28T11:00:00Z",
        isRead: false,
        hasAttachments: true,
        categories: ["follow-up"]
      }
    ], { append: true, totalCount: 2, source: "outlook_desktop" });

    expect(second.inbox).toHaveLength(2);
    expect(second.syncedMailboxMessages).toBe(2);
    expect(second.canLoadMoreMailbox).toBe(false);
    expect(second.inbox[0].subject).toBe("First duplicate");
  });

  it("preserves loaded message details during Outlook refreshes", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState(), [
      {
        id: "message-1",
        subject: "First",
        from: "A",
        fromEmail: "a@example.com",
        to: ["ethan@example.com"],
        preview: "First preview",
        receivedAt: "2026-05-28T12:00:00Z",
        isRead: false,
        hasAttachments: true,
        categories: [],
        body: "Full Outlook body",
        attachments: [{ id: "attachment-1", name: "deck.pdf", size: 2048 }]
      }
    ], { totalCount: 1, source: "outlook_desktop" });
    const refreshed = syncOutlookConnector(synced, [
      {
        id: "message-1",
        subject: "First",
        from: "A",
        fromEmail: "a@example.com",
        to: ["ethan@example.com"],
        preview: "Updated preview",
        receivedAt: "2026-05-28T12:00:00Z",
        isRead: true,
        hasAttachments: true,
        categories: ["Follow up"]
      }
    ], { totalCount: 1, source: "outlook_desktop" });

    expect(refreshed.inbox[0].preview).toBe("Updated preview");
    expect(refreshed.inbox[0].isRead).toBe(true);
    expect(refreshed.inbox[0].body).toBe("Full Outlook body");
    expect(refreshed.inbox[0].attachments).toHaveLength(1);
  });

  it("summarizes connector mail into dashboard search and extracts tasks", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState());
    const summarized = summarizeOutlookMessage(synced, "connector-message-sirna-trials");
    const searched = searchEmailSummaries(summarized, "RNA");

    expect(summarized.summaries[0].source).toBe("connector");
    expect(summarized.tasks.length).toBeGreaterThan(0);
    expect(searched.searchResults).toHaveLength(1);
  });

  it("cleans Outlook noise from generated summaries", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState(), [
      {
        id: "approval-message",
        subject: "Governance to approve: GXP-GOV-0003 - VIZZ Safety Data Sheet",
        from: "do_not_reply@ennov.com",
        fromEmail: "do_not_reply@ennov.com",
        to: ["ethan@example.com"],
        preview: "Please review this document.",
        receivedAt: "2026-05-28T12:00:00Z",
        isRead: false,
        hasAttachments: false,
        categories: [],
        body: [
          "You don't often get email from do_not_reply@ennov.com. Learn why this is important",
          "<https://aka.ms/LearnAboutSenderIdentification>",
          "You are a designated approver for the following document. Please review as soon as possible.",
          "Title: VIZZ Safety Data Sheet",
          "Reference: GXP-GOV-0003",
          "Version: 000",
          "Unit: Quality GxP Documents",
          "Issuer: Kruti NAKRANI",
          "Click link to access the document => https://nam09.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com"
        ].join("\n")
      }
    ]);
    const summarized = summarizeOutlookMessage(synced, "approval-message");

    expect(summarized.summaries[0].summary).toContain("Please review as soon as possible.");
    expect(summarized.summaries[0].summary).toContain("reference GXP-GOV-0003");
    expect(summarized.summaries[0].summary).not.toContain("aka.ms");
    expect(summarized.summaries[0].summary).not.toContain("safelinks");
  });

  it("searches synced mailbox body, recipients, and attachment names", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState(), [
      {
        id: "deep-message",
        subject: "Weekly note",
        from: "A",
        fromEmail: "a@example.com",
        to: ["recipient@example.com"],
        preview: "Short preview",
        receivedAt: "2026-05-28T12:00:00Z",
        isRead: false,
        hasAttachments: true,
        categories: [],
        body: "The detailed body mentions Yuvezzi launch readiness.",
        attachments: [{ id: "attachment-1", name: "launch-plan.pdf", size: 2048 }]
      }
    ]);

    expect(searchOutlookMailbox(synced, "Yuvezzi").mailboxSearchResults).toHaveLength(1);
    expect(searchOutlookMailbox(synced, "recipient@example.com").mailboxSearchResults).toHaveLength(1);
    expect(searchOutlookMailbox(synced, "launch-plan").mailboxSearchResults).toHaveLength(1);
  });

  it("records sent mail as a readable summary", () => {
    const state = upsertTestDraft(createInitialEmailAgentState(), {
      to: "test@example.com",
      subject: "Follow up",
      body: "Hi team,\n\nPlease review the updated launch plan by Friday.\n\nThanks,\nEthan",
      confirmedByUser: true
    });
    const recorded = recordSentTestEmail(state);

    expect(recorded.summaries[0].summary).toContain("Recorded a confirmed Outlook send to test@example.com about Follow up.");
    expect(recorded.summaries[0].summary).toContain("Please review the updated launch plan by Friday.");
    expect(recorded.summaries[0].summary).not.toContain('body "');
  });

  it("prepares reply drafts that still need confirmation", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState());
    const drafted = prepareReplyDraft(synced, "connector-message-linker");
    const reply = drafted.drafts.find((draft) => draft.id === "reply-connector-message-linker");

    expect(reply?.kind).toBe("reply");
    expect(reply?.status).toBe("draft");
    expect(reply?.requiresConfirmation).toBe(true);
  });

  it("updates message-specific reply drafts without touching the test draft", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState());
    const drafted = prepareReplyDraft(synced, "connector-message-linker");
    const updated = updateDraft(drafted, "reply-connector-message-linker", {
      body: "Thanks, I reviewed this and will follow up."
    });
    const reply = updated.drafts.find((draft) => draft.id === "reply-connector-message-linker");
    const testDraft = updated.drafts.find((draft) => draft.id === "test-email-draft");

    expect(reply?.body).toBe("Thanks, I reviewed this and will follow up.");
    expect(testDraft?.body).toBe("Test");
  });

  it("marks drafts saved after Outlook creates them", () => {
    const state = upsertTestDraft(createInitialEmailAgentState(), { to: "test@example.com", confirmedByUser: true });
    const saved = markDraftSaved(state, "test-email-draft", "Saved Outlook draft: Test");

    expect(saved.drafts[0].status).toBe("draft_saved");
    expect(saved.lastAction).toContain("Saved Outlook draft");
  });

  it("updates messages after Outlook read and category actions", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState());
    const messageId = synced.inbox[0].id;
    const read = applyOutlookMessageAction(synced, {
      messageId,
      action: "mark_read",
      result: "Marked Outlook message as read.",
      isRead: true
    });
    const categorized = applyOutlookMessageAction(read, {
      messageId,
      action: "add_category",
      result: "Added Outlook category.",
      categories: ["Follow up"]
    });

    expect(categorized.inbox[0].isRead).toBe(true);
    expect(categorized.inbox[0].categories).toContain("Follow up");
  });

  it("removes messages from the current view after Outlook move-like actions", () => {
    const synced = syncOutlookConnector(createInitialEmailAgentState());
    const messageId = synced.inbox[0].id;
    const archived = applyOutlookMessageAction(synced, {
      messageId,
      action: "archive",
      result: "Archived Outlook message.",
      removedFromCurrentView: true
    });

    expect(archived.inbox.some((message) => message.id === messageId)).toBe(false);
    expect(archived.mailboxSearchResults.some((message) => message.id === messageId)).toBe(false);
  });
});
