// Black-box test of the dashboard's Claude email AI path.
// Replicates exactly what src-tauri/src/main.rs (generate_email_ai_blocking) sends:
//   - reads the API key + model from the same SQLite app_settings the app uses
//   - normalizes the model the same way (normalize_claude_model)
//   - builds the same summary/reply prompts + system prompts
//   - POSTs to https://api.anthropic.com/v1/messages with the same headers/body
//   - parses the response the same way (anthropic_response_text)
// The API key is NEVER printed or logged.

import { DatabaseSync } from "node:sqlite";

const DB_PATH =
  "C:/Users/EthanMengle/AppData/Roaming/com.lenz.masteragentdashboard/dashboard.sqlite";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_CLAUDE_EMAIL_MODEL = "claude-sonnet-4-6";

// ---- mirror of normalize_claude_model() in main.rs ----
function normalizeClaudeModel(value) {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return DEFAULT_CLAUDE_EMAIL_MODEL;
  if (trimmed.startsWith("claude-")) return trimmed;
  const n = trimmed.toLowerCase().replace(/[_-]/g, " ");
  if (n.includes("haiku") && n.includes("4.5")) return "claude-haiku-4-5";
  if (n.includes("opus")) {
    if (n.includes("4.8") || n.includes("latest")) return "claude-opus-4-8";
    if (n.includes("4.7")) return "claude-opus-4-7";
    if (n.includes("4.6")) return "claude-opus-4-6";
    return "claude-opus-4-8";
  }
  if (n.includes("sonnet")) {
    if (n.includes("4.5")) return "claude-sonnet-4-5";
    return DEFAULT_CLAUDE_EMAIL_MODEL;
  }
  return DEFAULT_CLAUDE_EMAIL_MODEL;
}

function getSetting(db, key) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key);
  return row ? String(row.value) : undefined;
}

// ---- mirror of format_email_for_ai() ----
function formatEmailForAi(m, profile) {
  const attachments =
    m.attachments && m.attachments.length
      ? m.attachments.map((a) => `${a.name} (${a.size} bytes)`).join("; ")
      : m.hasAttachments
        ? "Attachment metadata not loaded."
        : "None";
  const body = (m.body && m.body.trim() ? m.body : m.preview).slice(0, 60000);
  return [
    `Dashboard user: ${profile?.displayName ?? "Ethan"}`,
    `Dashboard email: ${profile?.email ?? ""}`,
    `Message id: ${m.id}`,
    `From: ${m.from} <${m.fromEmail}>`,
    `To: ${m.to.join(", ")}`,
    `Received: ${m.receivedAt}`,
    `Subject: ${m.subject}`,
    `Importance: ${m.importance ?? "normal"}`,
    `Categories: ${m.categories.join(", ")}`,
    `Attachments: ${attachments}`,
    "",
    "Full email/thread body:",
    body,
  ].join("\n");
}

// ---- mirror of email_ai_prompt() ----
function emailAiPrompt(action, m, profile) {
  const context = formatEmailForAi(m, profile);
  if (action === "summary") {
    return (
      "Review the complete Outlook email/thread below. Treat the top/latest message as the primary item, but use quoted history when it changes context.\n" +
      "Summarize in clear business language for Ethan.\n" +
      "Include concrete asks, decisions, deadlines, dates, names, owners, commitments, numbers, document references, attachments, and important context.\n" +
      "Ignore boilerplate disclaimers and signatures unless they change the meaning.\n" +
      "Use this exact structure:\n" +
      "Summary:\nKey details:\nActions / owners:\nSuggested next step:\n" +
      "If there is no action needed, say that clearly.\n\n" +
      context
    );
  }
  return (
    "Review the complete Outlook email/thread below before drafting.\n" +
    "Identify the latest sender's ask, the thread history, any deadlines, attachments, decisions, and whether Ethan is the right person to respond.\n" +
    "Draft a professional, concise, friendly reply from Ethan that responds to the actual latest email and uses the thread context.\n" +
    "Do not write a generic acknowledgement such as 'Thanks, received.'\n" +
    "Do not invent facts, promises, dates, availability, approvals, documents, or attachments that are not supported by the email.\n" +
    "If information is missing, ask a specific clarifying question instead of pretending to know.\n" +
    "If the message needs action, address the action directly and include a practical next step.\n" +
    "If no reply is clearly needed, write a short reply only if it would move the thread forward; otherwise say no reply is recommended and explain why.\n" +
    "Return only the reply body, ready to paste into Outlook. Include an appropriate closing with Ethan's name.\n\n" +
    context
  );
}

function systemPrompt(action) {
  if (action === "summary")
    return "You are a careful executive email assistant. You read full Outlook threads, separate the latest message from quoted history, and produce faithful summaries without inventing details.";
  return "You are a careful executive email reply drafter for Ethan. You must ground every reply in the provided email thread, never produce generic filler, and never invent unsupported facts.";
}

// ---- mirror of anthropic_response_text() ----
function anthropicResponseText(value) {
  const blocks = Array.isArray(value?.content) ? value.content : [];
  const parts = blocks
    .filter((b) => b.type === "text" && typeof b.text === "string" && b.text.trim())
    .map((b) => b.text.trim());
  return parts.length ? parts.join("\n\n") : undefined;
}

async function callClaude(apiKey, model, action, message, profile) {
  const prompt = emailAiPrompt(action, message, profile);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      system: systemPrompt(action),
      messages: [{ role: "user", content: prompt }],
      max_tokens: action === "summary" ? 1200 : 700,
    }),
  });
  const text = await res.text();
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { source: "local_fallback", status: res.status, error: "non-JSON response" };
  }
  if (!res.ok) {
    return {
      source: "local_fallback",
      status: res.status,
      error: value?.error?.message ?? "non-200",
    };
  }
  const generated = anthropicResponseText(value);
  if (!generated) return { source: "local_fallback", status: res.status, error: "no text block" };
  return {
    source: "anthropic",
    status: res.status,
    model: value.model,
    usage: value.usage,
    text: generated,
  };
}

// ---- obviously-synthetic TEST emails (not real LENZ data) ----
const profile = { displayName: "Ethan Mengle", email: "ethan@lenz-tx.com" };

const testEmails = [
  {
    id: "TEST-thread-001",
    from: "Jordan Reyes",
    fromEmail: "jordan.reyes@example.com",
    to: ["ethan@lenz-tx.com"],
    subject: "Re: Q3 PV reconciliation log — need your sign-off by Fri",
    receivedAt: "2026-06-23T15:10:00Z",
    importance: "high",
    categories: ["action"],
    hasAttachments: true,
    attachments: [{ name: "PV_Reconciliation_Q3_DRAFT.xlsx", size: 48211 }],
    preview: "Ethan — can you confirm the Q3 numbers and send sign-off by Friday?",
    body: [
      "Hi Ethan,",
      "",
      "Following up on the Q3 pharmacovigilance reconciliation log (draft attached).",
      "Two open items I need from you before I can close Q3:",
      "1) Confirm the case count for June reconciles to 142 (I had 140 last week).",
      "2) Give written sign-off on the partner-transfer section so I can file it.",
      "",
      "I need both by end of day Friday June 26 to hit the filing window. Can you do that?",
      "",
      "Thanks,",
      "Jordan",
      "",
      "----- Original message -----",
      "From: Ethan Mengle",
      "Sent: Mon Jun 22",
      "Subject: Q3 PV reconciliation log",
      "Jordan — starting the Q3 recon now, will circle back with the June counts.",
    ].join("\n"),
  },
  {
    id: "TEST-thread-002",
    from: "Conference Team",
    fromEmail: "info@example-summit.io",
    to: ["ethan@lenz-tx.com"],
    subject: "Last call: 22% off BioPharma Summit ends Friday",
    receivedAt: "2026-06-23T09:02:00Z",
    importance: "normal",
    categories: ["newsletter", "event"],
    hasAttachments: false,
    preview: "Register before Friday to save 22% on the 2026 BioPharma Summit.",
    body: [
      "Save 22% on your pass to the 2026 BioPharma Summit if you register before Friday.",
      "Speakers, networking, and workshops across three days in Boston.",
      "Group packs available. Click to register.",
    ].join("\n"),
  },
];

async function main() {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const apiKey = getSetting(db, "openai_api_key");
  const rawModel = getSetting(db, "openai_email_model");
  db.close();

  const keyOk = !!apiKey && apiKey.startsWith("sk-ant-") && apiKey.length >= 40;
  console.log("=== Config (from dashboard.sqlite) ===");
  console.log(`API key present: ${!!apiKey}  valid-shape: ${keyOk}  (value hidden)`);
  console.log(`Stored model label: ${JSON.stringify(rawModel)}`);
  const model = normalizeClaudeModel(rawModel ?? "");
  console.log(`Effective model (after normalize): ${model}`);
  if (!keyOk) {
    console.log("\nKey missing/invalid -> app would use LOCAL FALLBACK. Stopping.");
    process.exit(1);
  }

  let allClaude = true;
  for (const email of testEmails) {
    for (const action of ["summary", "reply"]) {
      const label = `${action.toUpperCase()} | ${email.subject}`;
      process.stdout.write(`\n========== ${label} ==========\n`);
      try {
        const r = await callClaude(apiKey, model, action, email, profile);
        if (r.source === "anthropic") {
          console.log(`source: anthropic  (UI label: "Claude ${action === "summary" ? "Summary" : "Reply Draft"}")`);
          console.log(`HTTP ${r.status}  model=${r.model}  tokens in/out=${r.usage?.input_tokens}/${r.usage?.output_tokens}`);
          console.log("--- generated text ---");
          console.log(r.text);
        } else {
          allClaude = false;
          console.log(`source: local_fallback  HTTP ${r.status}  reason: ${r.error}`);
          console.log(`(UI label would be "Local Fallback ${action === "summary" ? "Summary" : "Reply Draft"}")`);
        }
      } catch (err) {
        allClaude = false;
        console.log(`ERROR (network/other) -> app would fall back locally: ${err.message}`);
      }
    }
  }

  console.log(`\n=== RESULT: ${allClaude ? "ALL responses came from Claude (anthropic)" : "Some responses fell back to local"} ===`);
  process.exit(allClaude ? 0 : 2);
}

main();
