import { describe, expect, it } from "vitest";
import {
  AGENT_IDS,
  extractRepo,
  extractUrls,
  isAgentId,
  parseAutomation,
  parseFileBlocks,
  parseIntervalMinutes,
  pickDelegations,
  requiresApproval,
  stepsFor
} from "../src/lib/agents/plan";

describe("agent planning helpers", () => {
  it("recognises only known agent ids", () => {
    for (const id of AGENT_IDS) expect(isAgentId(id)).toBe(true);
    expect(isAgentId("hacker")).toBe(false);
    expect(isAgentId(42)).toBe(false);
  });

  it("gives every agent a non-empty ordered plan", () => {
    for (const id of AGENT_IDS) {
      const steps = stepsFor(id);
      expect(steps.length).toBeGreaterThan(1);
      expect(new Set(steps).size).toBe(steps.length);
    }
  });

  it("requires approval for writes but not reads", () => {
    expect(requiresApproval("github", "Explain owner/repo src/index.ts")).toBe(
      false
    );
    expect(requiresApproval("github", "Commit this change to owner/repo")).toBe(
      true
    );
    expect(
      requiresApproval("github", "Open a pull request for owner/repo")
    ).toBe(true);
    expect(requiresApproval("automation", "Every day summarise the news")).toBe(
      true
    );
    expect(requiresApproval("engineer", "Commit to the repo")).toBe(false);
  });

  it("extracts fenced files with a path on the first line", () => {
    const text = [
      "Plan: build it.",
      "```html",
      "index.html",
      "<h1>Hello</h1>",
      "```",
      "```css",
      "styles.css",
      "h1 { color: cyan; }",
      "```"
    ].join("\n");
    const files = parseFileBlocks(text);
    expect(files.map((file) => file.path)).toEqual([
      "index.html",
      "styles.css"
    ]);
    expect(files[0].content).toBe("<h1>Hello</h1>");
  });

  it("uses the info string when it is a path", () => {
    const files = parseFileBlocks("```src/app.ts\nexport const a = 1;\n```");
    expect(files).toEqual([
      { path: "src/app.ts", content: "export const a = 1;" }
    ]);
  });

  it("parses scheduling intervals", () => {
    expect(parseIntervalMinutes("every 15 minutes")).toBe(15);
    expect(parseIntervalMinutes("every 2 hours")).toBe(120);
    expect(parseIntervalMinutes("daily")).toBe(1440);
    expect(parseIntervalMinutes("hourly")).toBe(60);
    expect(parseIntervalMinutes("every 1 minute")).toBe(5);
    expect(parseIntervalMinutes("no schedule")).toBe(60);
  });

  it("builds an automation spec", () => {
    const spec = parseAutomation(
      "Morning brief. Every 6 hours research AI news using the researcher agent."
    );
    expect(spec.intervalMinutes).toBe(360);
    expect(spec.agent).toBe("researcher");
    expect(spec.name).toBe("Morning brief");
  });

  it("accepts at most three valid delegations", () => {
    const plan = JSON.stringify([
      { agent: "engineer", title: "Code", instruction: "Write it" },
      { agent: "chief", title: "Loop", instruction: "Nope" },
      { agent: "researcher", title: "Facts", instruction: "Research" },
      { agent: "browser", title: "Page", instruction: "Read" },
      { agent: "media", title: "Art", instruction: "Draw" }
    ]);
    const delegations = pickDelegations(`Here you go:\n${plan}`);
    expect(delegations).toHaveLength(3);
    expect(delegations.map((entry) => entry.agent)).toEqual([
      "engineer",
      "researcher",
      "browser"
    ]);
  });

  it("returns no delegations for prose", () => {
    expect(pickDelegations("I can do this directly.")).toEqual([]);
    expect(pickDelegations("[not json]")).toEqual([]);
  });

  it("extracts repository names and URLs", () => {
    expect(extractRepo("review maththewodishoo/agents please")).toBe(
      "maththewodishoo/agents"
    );
    expect(extractUrls("see https://a.dev/x, and https://b.dev/y.")).toEqual([
      "https://a.dev/x",
      "https://b.dev/y"
    ]);
  });
});
