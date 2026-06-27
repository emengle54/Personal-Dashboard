// Black-box test of the dashboard's Claude AI Compose path.
// Mirrors compose_email_ai_blocking() in src-tauri/src/main.rs:
//   same system prompt, same prompt format, same max_tokens (900),
//   same headers/body, same FellBack conditions. API key is never printed.
// Also measures latency vs the app's 25s reqwest timeout.

import { DatabaseSync } from "node:sqlite";

const DB_PATH =
  "C:/Users/EthanMengle/AppData/Roaming/com.lenz.masteragentdashboard/dashboard.sqlite";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_CLAUDE_EMAIL_MODEL = "claude-sonnet-4-6";
const APP_TIMEOUT_MS = 25000;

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

// ---- mirror of compose_email_system_prompt() ----
const SYSTEM =
  "You are an expert executive assistant who drafts polished, professional emails for the user. " +
  "Turn the user's rough notes or instructions into a clear, well-structured, ready-to-send email " +
  "written in a professional, concise, and friendly voice. " +
  "Use only information the instruction supports. Never invent facts, names, dates, times, " +
  "commitments, numbers, prices, or attachments; when a required specific is missing, insert a " +
  "clearly marked [PLACEHOLDER] for the user to fill in rather than guessing.";

// ---- mirror of compose_email_prompt() ----
function composePrompt(instruction, sender = "Ethan") {
  return (
    "Write a complete email based on the instruction below.\n" +
    "Return EXACTLY this format, with nothing before or after it:\n" +
    "To: <recipient email address only if the instruction provides one, otherwise leave blank>\n" +
    "Subject: <a concise, specific subject line>\n" +
    "\n" +
    `<the full email body, including a greeting and a sign-off from ${sender}>\n\n` +
    "Rules:\n" +
    "- Keep it professional, concise, and friendly.\n" +
    "- Use only information supported by the instruction. Do not invent facts, names, dates, numbers, or attachments.\n" +
    "- The To line must contain a real email address. If the instruction only names a person without an email address, leave To blank.\n" +
    "- For any specific detail the instruction does not provide, insert a [PLACEHOLDER] the user can fill in.\n" +
    "- Output only the email in the format above; do not add commentary or explain your choices.\n\n" +
    "Instruction:\n" + instruction
  );
}

// ---- mirror of anthropic_response_text() ----
function anthropicResponseText(value) {
  const blocks = Array.isArray(value?.content) ? value.content : [];
  const parts = blocks
    .filter((b) => b.type === "text" && typeof b.text === "string" && b.text.trim())
    .map((b) => b.text.trim());
  return parts.length ? parts.join("\n\n") : undefined;
}

// ---- mirror of parse_composed_email() ----
function parseComposedEmail(text) {
  let to = "", subject = "", bodyLines = [], headersDone = false;
  for (const line of text.split("\n")) {
    if (headersDone) { bodyLines.push(line); continue; }
    const trimmed = line.replace(/^\s+/, "");
    const lower = trimmed.toLowerCase();
    if (!to && lower.startsWith("to:")) { to = trimmed.slice(3).trim(); continue; }
    if (!subject && lower.startsWith("subject:")) { subject = trimmed.slice(8).trim(); headersDone = true; continue; }
    if (trimmed === "") continue;
    headersDone = true; bodyLines.push(line);
  }
  return { to, subject, body: bodyLines.join("\n").trim() };
}

async function compose(apiKey, model, instruction) {
  const t0 = Date.now();
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      system: SYSTEM,
      messages: [{ role: "user", content: composePrompt(instruction) }],
      max_tokens: 900,
    }),
  });
  const text = await res.text();
  const ms = Date.now() - t0;
  let value;
  try { value = JSON.parse(text); }
  catch { return { source: "local_fallback", status: res.status, error: "non-JSON", ms }; }
  if (!res.ok) return { source: "local_fallback", status: res.status, error: value?.error?.message ?? "non-200", ms };
  const generated = anthropicResponseText(value);
  if (!generated) return { source: "local_fallback", status: res.status, error: "no text block", ms };
  return { source: "anthropic", status: res.status, usage: value.usage, ms, parsed: parseComposedEmail(generated), raw: generated };
}

async function main() {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const apiKey = getSetting(db, "openai_api_key");
  const model = normalizeClaudeModel(getSetting(db, "openai_email_model") ?? "");
  db.close();
  console.log(`Effective model: ${model}  | app timeout: ${APP_TIMEOUT_MS}ms\n`);

  const instruction =
    "Let Jordan know I'll send the Q3 reconciliation numbers by Thursday and ask for the latest reporting template.";

  for (let i = 1; i <= 3; i++) {
    process.stdout.write(`===== Compose run ${i} =====\n`);
    try {
      const r = await compose(apiKey, model, instruction);
      if (r.source === "anthropic") {
        const slow = r.ms > APP_TIMEOUT_MS ? "  ⚠ EXCEEDS APP TIMEOUT" : "";
        console.log(`source: anthropic  HTTP ${r.status}  ${r.ms}ms${slow}  tokens=${r.usage?.input_tokens}/${r.usage?.output_tokens}`);
        console.log(`parsed.to:      ${JSON.stringify(r.parsed.to)}`);
        console.log(`parsed.subject: ${JSON.stringify(r.parsed.subject)}`);
        console.log(`parsed.body[0]: ${JSON.stringify(r.parsed.body.split("\n")[0])}`);
      } else {
        console.log(`source: local_fallback  HTTP ${r.status}  ${r.ms}ms  reason: ${r.error}`);
      }
    } catch (err) {
      console.log(`ERROR (would fall back): ${err.message}`);
    }
    console.log("");
  }
}

main();
