import { describe, expect, it } from "vitest";
import { MasterAgent } from "./masterAgent";

describe("MasterAgent", () => {
  const agent = new MasterAgent();

  it("routes file-search language to the File Finder and Organizer Agent", () => {
    const parsed = agent.parse("Find the latest pharmacovigilance file about AE intake.");
    expect(parsed.assignedAgentId).toBe("file-finder-organizer-agent");
    expect(parsed.intent).toBe("search_files");
  });

  it("routes agent registry requests to the master agent", () => {
    const parsed = agent.parse("What agents do I currently have?");
    expect(parsed.assignedAgentId).toBe("master-agent");
    expect(parsed.intent).toBe("list_agents");
  });

  it("knows Kodex is a future handoff target", () => {
    const parsed = agent.parse("Add Kodex handoff to the roadmap.");
    expect(parsed.assignedAgentId).toBe("kodex-agent");
    expect(parsed.intent).toBe("future_handoff");
  });

  it("routes app launches to the Launcher Agent", () => {
    const parsed = agent.parse("open excel");
    expect(parsed.assignedAgentId).toBe("local-app-launcher-agent");
    expect(parsed.intent).toBe("launch_app");
    expect(parsed.entities.appId).toBe("excel");
  });

  it("routes AI requests to the AI Hub agent", () => {
    const parsed = agent.parse("ask claude to summarize this");
    expect(parsed.assignedAgentId).toBe("claude-agent");
    expect(parsed.intent).toBe("ai_handoff");
    expect(parsed.entities.system).toBe("claude");
  });

  it("captures tasks from natural language", () => {
    const parsed = agent.parse("add task: follow up on the PVA redlines");
    expect(parsed.intent).toBe("add_task");
    expect(parsed.entities.title).toBe("follow up on the PVA redlines");
  });

  it("captures notes from natural language", () => {
    const parsed = agent.parse("note: VIZZ launch sync moved to Thursday");
    expect(parsed.intent).toBe("add_note");
    expect(parsed.entities.body).toBe("VIZZ launch sync moved to Thursday");
  });

  it("opens URLs and web searches", () => {
    expect(agent.parse("open github.com").intent).toBe("open_url");
    const search = agent.parse("search the web for ophthalmology congresses 2026");
    expect(search.intent).toBe("web_search");
    expect(search.entities.query).toBe("ophthalmology congresses 2026");
  });

  it("still routes genuine file queries to the file agent", () => {
    const parsed = agent.parse("Find the latest pharmacovigilance file about AE intake.");
    expect(parsed.assignedAgentId).toBe("file-finder-organizer-agent");
    expect(parsed.intent).toBe("search_files");
  });
});
