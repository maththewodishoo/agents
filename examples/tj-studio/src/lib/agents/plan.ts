import type { AgentId } from "../../shared";

export const AGENT_IDS: AgentId[] = [
  "chief",
  "engineer",
  "debugger",
  "researcher",
  "browser",
  "github",
  "uiux",
  "testing",
  "automation",
  "media"
];

export function isAgentId(value: unknown): value is AgentId {
  return typeof value === "string" && AGENT_IDS.includes(value as AgentId);
}

export function stepsFor(agent: AgentId): string[] {
  switch (agent) {
    case "chief":
      return [
        "Understand the request",
        "Draft a plan",
        "Delegate to specialists",
        "Synthesise results"
      ];
    case "engineer":
      return [
        "Inspect context",
        "Design the change",
        "Write the code",
        "Summarise what changed"
      ];
    case "debugger":
      return [
        "Read the failure",
        "Form a hypothesis",
        "Propose or apply a fix",
        "Verify reasoning"
      ];
    case "researcher":
      return [
        "Collect sources",
        "Read the material",
        "Synthesise findings",
        "List next steps"
      ];
    case "browser":
      return ["Validate URLs", "Fetch pages", "Extract content", "Summarise"];
    case "github":
      return [
        "Resolve repository",
        "Read state",
        "Prepare change",
        "Apply approved change"
      ];
    case "uiux":
      return [
        "Clarify the goal",
        "Define structure",
        "Specify visuals",
        "Deliver design spec"
      ];
    case "testing":
      return ["Locate tests", "Run checks", "Report failures"];
    case "automation":
      return [
        "Parse schedule",
        "Draft automation",
        "Await approval",
        "Register automation"
      ];
    case "media":
      return [
        "Check provider availability",
        "Generate media",
        "Store the result"
      ];
  }
}

const WRITE_INTENT =
  /\b(commit|push|create (a )?(branch|file|pull request)|open (a )?pull request|update (the )?file|delete|remove|merge|deploy)\b/i;

export function requiresApproval(agent: AgentId, instruction: string): boolean {
  if (agent === "automation") return true;
  if (agent === "github") return WRITE_INTENT.test(instruction);
  return false;
}

const FILE_PATH_LINE =
  /^(?:\/\/|#|\/\*|<!--)?\s*((?:[\w.-]+\/)*[\w.-]+\.(?:ts|tsx|js|jsx|css|html|json|md|py|go|rs|sql|yml|yaml|toml|txt|svg))\s*(?:\*\/|-->)?\s*$/;

/** Extracts fenced files whose first line is a path, or whose info string is a path. */
export function parseFileBlocks(
  text: string
): { path: string; content: string }[] {
  const blocks: { path: string; content: string }[] = [];
  const pattern = /```([a-zA-Z0-9_+./-]*)\n([\s\S]*?)```/g;
  let match = pattern.exec(text);
  while (match) {
    const info = match[1].trim();
    const body = match[2];
    const firstLine = body.split("\n")[0]?.trim() ?? "";
    const pathMatch = firstLine.match(FILE_PATH_LINE);
    if (pathMatch) {
      blocks.push({
        path: pathMatch[1],
        content: body.split("\n").slice(1).join("\n").replace(/\s+$/, "")
      });
    } else if (/^[\w./-]+\.\w+$/.test(info)) {
      blocks.push({ path: info, content: body.replace(/\s+$/, "") });
    }
    match = pattern.exec(text);
  }
  const seen = new Set<string>();
  return blocks
    .filter((block) => {
      if (seen.has(block.path)) return false;
      seen.add(block.path);
      return true;
    })
    .slice(0, 20);
}

export function extractCodeBlock(text: string): string | null {
  const match = text.match(/```[a-zA-Z0-9_+-]*\n([\s\S]*?)```/);
  return match ? match[1].replace(/\s+$/, "") : null;
}

export function extractRepo(text: string): string | null {
  const match = text.match(/\b([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\b/);
  if (!match) return null;
  // Ignore things that look like paths or versions rather than owner/repo.
  if (/^(https?|www)$/i.test(match[1])) return null;
  if (/^\d+$/.test(match[2])) return null;
  return `${match[1]}/${match[2]}`;
}

export function extractRepoPath(text: string): string | null {
  const match = text.match(
    /(?:^|\s)((?:[\w.-]+\/)*[\w.-]+\.(?:ts|tsx|js|jsx|json|md|css|html|py|go|rs|yml|yaml|toml|sql|sh|txt|svg))\b/
  );
  return match ? match[1] : null;
}

export function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
  return [...new Set(matches.map((url) => url.replace(/[.,;:]+$/, "")))].slice(
    0,
    4
  );
}

export function parseIntervalMinutes(text: string): number {
  const minutes = text.match(/every\s+(\d+)\s*(minute|min)/i);
  if (minutes) return clamp(Number(minutes[1]), 5, 10_080);
  const hours = text.match(/every\s+(\d+)\s*(hour|hr)/i);
  if (hours) return clamp(Number(hours[1]) * 60, 5, 10_080);
  const days = text.match(/every\s+(\d+)\s*day/i);
  if (days) return clamp(Number(days[1]) * 1440, 5, 10_080);
  if (/\b(daily|every day)\b/i.test(text)) return 1440;
  if (/\b(hourly|every hour)\b/i.test(text)) return 60;
  return 60;
}

function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export interface ParsedAutomation {
  name: string;
  instruction: string;
  agent: AgentId;
  intervalMinutes: number;
}

export function parseAutomation(text: string): ParsedAutomation {
  const agentMatch = text.match(
    /\b(?:with|using)\s+(?:the\s+)?(chief|engineer|debugger|researcher|browser|github|uiux|testing|media)\b/i
  );
  const agent = agentMatch
    ? (agentMatch[1].toLowerCase() as AgentId)
    : "researcher";
  const nameSource = text.split(/[.\n]/)[0]?.trim() ?? "Scheduled task";
  return {
    name: nameSource.slice(0, 80) || "Scheduled task",
    instruction: text.trim(),
    agent,
    intervalMinutes: parseIntervalMinutes(text)
  };
}

export function pickDelegations(
  text: string
): { agent: AgentId; title: string; instruction: string }[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(parsed)) return [];
    const delegations: {
      agent: AgentId;
      title: string;
      instruction: string;
    }[] = [];
    for (const item of parsed) {
      if (delegations.length >= 3) break;
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const agent = record.agent;
      if (!isAgentId(agent) || agent === "chief") continue;
      const instruction =
        typeof record.instruction === "string" ? record.instruction : "";
      const title =
        typeof record.title === "string"
          ? record.title
          : instruction.slice(0, 60);
      if (!instruction.trim()) continue;
      delegations.push({ agent, title: title.slice(0, 100), instruction });
    }
    return delegations;
  } catch {
    return [];
  }
}
