import type {
  AgentId,
  AgentTask,
  ApprovalRequest,
  TaskLogLevel
} from "../../shared";
import { complete } from "../ai";
import { commitFile, getFile, listContents } from "../github";
import { generateImage, generateSpeech } from "../media";
import { fetchPage, runResearch } from "../research";
import {
  parseAutomation,
  parseFileBlocks,
  pickDelegations,
  requiresApproval,
  type ParsedAutomation
} from "./plan";
import { agentDefinition } from "./definitions";

export class TaskCancelledError extends Error {
  constructor() {
    super("Task cancelled");
    this.name = "TaskCancelledError";
  }
}

export interface RunnerHooks {
  log: (level: TaskLogLevel, message: string) => void;
  progress: (fraction: number) => void;
  abort: AbortSignal;
  approved: boolean;
  model: string;
  delegate?: (
    agent: AgentId,
    title: string,
    instruction: string
  ) => Promise<string>;
}

export interface RunOutcome {
  status: "completed" | "waiting_approval" | "failed";
  result: string;
  approval?: ApprovalRequest;
  error?: string;
  automation?: ParsedAutomation;
}

function ensureLive(hooks: RunnerHooks): void {
  if (hooks.abort.aborted) throw new TaskCancelledError();
}

async function projectContext(
  env: Env,
  projectId: string | null
): Promise<string> {
  if (!projectId) return "";
  const files = await env.DB.prepare(
    "SELECT path, content FROM project_files WHERE project_id = ? ORDER BY path LIMIT 20"
  )
    .bind(projectId)
    .all<{ path: string; content: string }>();
  if (!files.results?.length) return "";
  let budget = 12_000;
  const parts: string[] = [];
  for (const file of files.results) {
    if (budget <= 0) break;
    const content = file.content.slice(0, Math.min(budget, 4000));
    parts.push(`--- ${file.path} ---\n${content}`);
    budget -= content.length;
  }
  return `\n\nCurrent project files:\n\n${parts.join("\n\n")}`;
}

function extractImagePrompt(instruction: string): string {
  return instruction
    .replace(
      /^(please\s+)?(generate|create|make|draw)\s+(an?\s+)?(image|picture|illustration)\s*(of|showing|for)?\s*/i,
      ""
    )
    .trim();
}

export async function executeAgentTask(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  const definition = agentDefinition(task.agent);
  ensureLive(hooks);
  hooks.progress(0.05);
  hooks.log("info", `${definition.name} started: ${task.title}`);
  await env.DB.prepare(
    "UPDATE task_history SET status = 'running' WHERE id = ?"
  )
    .bind(task.id)
    .run()
    .catch(() => undefined);

  try {
    switch (task.agent) {
      case "chief":
        return await runChief(env, task, hooks);
      case "engineer":
      case "uiux":
        return await runCodeAgent(env, task, hooks);
      case "debugger":
        return await runDebugger(env, task, hooks);
      case "researcher":
        return await runResearcher(env, task, hooks);
      case "browser":
        return await runBrowser(env, task, hooks);
      case "github":
        return await runGitHub(env, task, hooks);
      case "testing":
        return await runTesting(env, task, hooks);
      case "automation":
        return await runAutomation(env, task, hooks);
      case "media":
        return await runMedia(env, task, hooks);
    }
  } catch (error) {
    if (error instanceof TaskCancelledError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    hooks.log("error", message);
    return { status: "failed", result: "", error: message };
  }
}

async function runCodeAgent(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  ensureLive(hooks);
  hooks.progress(0.25);
  hooks.log("info", "Loading project context");
  const context = await projectContext(env, task.projectId);
  ensureLive(hooks);
  hooks.progress(0.45);
  const isDesign = task.agent === "uiux";
  const answer = await complete(env, {
    model: hooks.model,
    system: agentDefinition(task.agent).system,
    prompt: isDesign
      ? `Design request:\n${task.instruction}${context}\n\nDeliver a complete design specification and the key screens as structured notes.`
      : `Task:\n${task.instruction}${context}\n\nReturn complete files. Put the file path on the first line inside each code block.`,
    maxTokens: 2600,
    signal: hooks.abort
  });
  ensureLive(hooks);
  hooks.progress(0.85);

  if (task.projectId && !isDesign) {
    const files = parseFileBlocks(answer);
    for (const file of files) {
      await env.DB.prepare(
        "INSERT INTO project_files (id, project_id, path, content, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(project_id, path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at"
      )
        .bind(
          crypto.randomUUID(),
          task.projectId,
          file.path,
          file.content,
          Date.now()
        )
        .run();
    }
    if (files.length > 0) {
      hooks.log(
        "success",
        `Saved ${files.length} generated file(s) to the project: ${files
          .map((file) => file.path)
          .join(", ")}`
      );
    }
  }

  hooks.progress(1);
  return { status: "completed", result: answer };
}

async function runDebugger(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  ensureLive(hooks);
  hooks.progress(0.3);
  hooks.log("info", "Reading the reported failure");
  const context = await projectContext(env, task.projectId);
  const answer = await complete(env, {
    model: hooks.model,
    system: agentDefinition("debugger").system,
    prompt: `Failure report:\n${task.instruction}${context}\n\nGive: root cause, minimal patch, and what must be run to verify it.`,
    maxTokens: 2000,
    signal: hooks.abort
  });
  ensureLive(hooks);
  hooks.progress(1);
  hooks.log("warn", "Fix is a proposal; it has not been executed.");
  return { status: "completed", result: answer };
}

async function runResearcher(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  ensureLive(hooks);
  hooks.progress(0.2);
  hooks.log("info", "Collecting sources");
  const urls = (task.instruction.match(/https?:\/\/[^\s<>"')]+/gi) ?? []).slice(
    0,
    4
  );
  const research = await runResearch(env, {
    question: task.instruction,
    urls,
    model: hooks.model
  });
  ensureLive(hooks);
  hooks.progress(0.9);
  hooks.log("success", `${research.sources.length} source(s) collected`);
  const citations = research.sources
    .map((source, index) => `[${index + 1}] ${source.title} — ${source.url}`)
    .join("\n");
  return {
    status: "completed",
    result: `${research.summary}\n\n### Sources\n${citations}`
  };
}

async function runBrowser(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  const urls = (task.instruction.match(/https?:\/\/[^\s<>"')]+/gi) ?? []).slice(
    0,
    4
  );
  if (urls.length === 0) {
    return {
      status: "failed",
      result: "",
      error:
        "The Browser agent needs at least one explicit https URL. It fetches static HTML; it is not a JavaScript browser, so interactive sites and logins are unsupported."
    };
  }
  const pages: string[] = [];
  for (const [index, url] of urls.entries()) {
    ensureLive(hooks);
    hooks.progress(0.1 + (index / urls.length) * 0.5);
    hooks.log("info", `Fetching ${url}`);
    try {
      const page = await fetchPage(url);
      pages.push(
        `URL: ${page.url}\nTitle: ${page.title}\n${page.text.slice(0, 6000)}`
      );
      hooks.log("success", `Fetched ${page.title || page.url}`);
    } catch (error) {
      hooks.log(
        "warn",
        `Could not fetch ${url}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  if (pages.length === 0) {
    return {
      status: "failed",
      result: "",
      error: "None of the URLs could be fetched."
    };
  }
  const answer = await complete(env, {
    model: hooks.model,
    system: agentDefinition("browser").system,
    prompt: `Question: ${task.instruction}\n\nExtracted page text:\n\n${pages.join("\n\n---\n\n")}`,
    maxTokens: 1600,
    signal: hooks.abort
  });
  hooks.progress(1);
  return { status: "completed", result: answer };
}

async function runGitHub(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  const repoMatch = task.instruction.match(
    /\b([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\b/
  );
  if (!repoMatch) {
    return {
      status: "failed",
      result: "",
      error:
        "Include a repository in owner/name form so the GitHub agent knows where to work."
    };
  }
  const repo = `${repoMatch[1]}/${repoMatch[2]}`;
  const pathMatch = task.instruction.match(
    /(?:^|\s)((?:[\w.-]+\/)*[\w.-]+\.(?:ts|tsx|js|jsx|json|md|css|html|py|go|rs|yml|yaml|toml|sql|sh|txt))\b/
  );
  const path = pathMatch?.[1] ?? "";
  const writeIntent = requiresApproval("github", task.instruction);
  const branchMatch = task.instruction.match(
    /\bbranch\s+([A-Za-z0-9._/-]{1,80})/i
  );
  const codeMatch = task.instruction.match(/```[a-zA-Z0-9_+-]*\n([\s\S]*?)```/);

  ensureLive(hooks);
  hooks.progress(0.2);

  if (writeIntent) {
    if (!path || !codeMatch) {
      return {
        status: "failed",
        result: "",
        error:
          "A GitHub write needs a target file path and a fenced code block containing the new content."
      };
    }
    if (!hooks.approved) {
      return {
        status: "waiting_approval",
        result: "",
        approval: {
          action: "github.commit",
          summary: `Write ${path} in ${repo}${branchMatch ? ` on branch ${branchMatch[1]}` : ""}`
        }
      };
    }
    hooks.log("info", `Writing ${path} to ${repo}`);
    const result = await commitFile(env, {
      repo,
      path,
      content: codeMatch[1],
      message: `TJ Studio: update ${path}`,
      branch: branchMatch?.[1]
    });
    hooks.progress(1);
    hooks.log("success", `Commit ${result.commit.slice(0, 7)} created`);
    return {
      status: "completed",
      result: `Committed \`${path}\` to ${repo}.\n\nCommit: ${result.url}\nSHA: ${result.commit}`
    };
  }

  hooks.log("info", `Reading ${repo}`);
  if (path) {
    const file = await getFile(env, repo, path);
    hooks.progress(0.6);
    const answer = await complete(env, {
      model: hooks.model,
      system: agentDefinition("github").system,
      prompt: `Repository: ${repo}\nFile: ${file.path}\n\n${file.content.slice(0, 12_000)}\n\nExplain this file.`,
      maxTokens: 1600,
      signal: hooks.abort
    });
    hooks.progress(1);
    return { status: "completed", result: answer };
  }

  const entries = await listContents(env, repo, "");
  hooks.progress(0.6);
  const listing = entries
    .slice(0, 60)
    .map((entry) => `${entry.type === "dir" ? "dir " : "file"} ${entry.path}`)
    .join("\n");
  const answer = await complete(env, {
    model: hooks.model,
    system: agentDefinition("github").system,
    prompt: `Repository: ${repo}\nRoot contents:\n${listing}\n\nSummarise the repository structure and suggest where to start.`,
    maxTokens: 1400,
    signal: hooks.abort
  });
  hooks.progress(1);
  return { status: "completed", result: answer };
}

async function runTesting(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  const endpoint = env.EXEC_ENDPOINT?.trim();
  hooks.progress(0.2);
  if (!endpoint) {
    hooks.log("warn", "No execution backend configured");
    const review = await complete(env, {
      model: hooks.model,
      system: agentDefinition("testing").system,
      prompt: `Un-executed testing request:\n${task.instruction}\n\nProvide a static review and the exact commands a real runner should execute. Label clearly that nothing ran.`,
      maxTokens: 1400,
      signal: hooks.abort
    });
    return {
      status: "failed",
      result: review,
      error:
        "No execution backend is configured, so no tests were run. Set EXEC_ENDPOINT (an OpenHands-compatible runner) in the Worker to enable real test execution."
    };
  }
  hooks.log("info", "Sending checks to the configured execution backend");
  const response = await fetch(`${endpoint.replace(/\/$/, "")}/api/run`, {
    method: "POST",
    signal: hooks.abort,
    headers: {
      "content-type": "application/json",
      ...(env.EXEC_TOKEN ? { authorization: `Bearer ${env.EXEC_TOKEN}` } : {})
    },
    body: JSON.stringify({
      instruction: task.instruction,
      agent: task.agent,
      projectId: task.projectId
    })
  });
  const body = (await response.text()).slice(0, 20_000);
  hooks.progress(1);
  if (!response.ok) {
    hooks.log("error", `Execution backend returned ${response.status}`);
    return {
      status: "failed",
      result: body,
      error: `Execution backend returned ${response.status}.`
    };
  }
  hooks.log("success", "Execution backend completed the run");
  return { status: "completed", result: body };
}

async function runAutomation(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  const spec = parseAutomation(task.instruction);
  hooks.progress(0.5);
  if (!hooks.approved) {
    return {
      status: "waiting_approval",
      result: "",
      approval: {
        action: "automation.register",
        summary: `Register "${spec.name}" every ${spec.intervalMinutes} minutes using the ${spec.agent} agent`
      },
      automation: spec
    };
  }
  await env.DB.prepare(
    "INSERT INTO automations (id, name, instruction, agent, interval_minutes, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
  )
    .bind(
      crypto.randomUUID(),
      spec.name,
      spec.instruction,
      spec.agent,
      spec.intervalMinutes,
      Date.now()
    )
    .run();
  hooks.progress(1);
  hooks.log(
    "success",
    `Automation registered every ${spec.intervalMinutes} minutes`
  );
  return {
    status: "completed",
    result: `Automation "${spec.name}" registered. It runs every ${spec.intervalMinutes} minutes with the ${spec.agent} agent.`
  };
}

async function runMedia(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  if (/\b(video|animate|animation|clip)\b/i.test(task.instruction)) {
    return {
      status: "failed",
      result: "",
      error:
        "Video generation is not provided by Workers AI. Configure a dedicated video provider and an integration point before requesting video."
    };
  }
  if (/\b(speech|voice|say|narrate|audio)\b/i.test(task.instruction)) {
    const media = await generateSpeech(env, { text: task.instruction });
    hooks.progress(1);
    return {
      status: "completed",
      result: `Generated audio with ${media.model}.\n\nMedia library id: ${media.id}\nURL: ${media.url}`
    };
  }
  const prompt = extractImagePrompt(task.instruction);
  hooks.log("info", `Generating image: ${prompt.slice(0, 120)}`);
  const media = await generateImage(env, { prompt });
  hooks.progress(1);
  return {
    status: "completed",
    result: `Generated an image with ${media.model}.\n\nMedia library id: ${media.id}\nURL: ${media.url}`
  };
}

async function runChief(
  env: Env,
  task: AgentTask,
  hooks: RunnerHooks
): Promise<RunOutcome> {
  ensureLive(hooks);
  hooks.progress(0.15);
  hooks.log("info", "Drafting a plan");
  const planText = await complete(env, {
    model: hooks.model,
    system: agentDefinition("chief").system,
    prompt: `Goal:\n${task.instruction}`,
    maxTokens: 900,
    signal: hooks.abort
  });
  ensureLive(hooks);
  const delegations = pickDelegations(planText);

  if (delegations.length === 0 || !hooks.delegate) {
    hooks.progress(1);
    hooks.log("info", "No specialist delegation needed");
    return { status: "completed", result: planText };
  }

  hooks.progress(0.35);
  const results: string[] = [];
  for (const [index, delegation] of delegations.entries()) {
    ensureLive(hooks);
    hooks.log(
      "info",
      `Delegating to ${delegation.agent}: ${delegation.title} (${index + 1}/${delegations.length})`
    );
    const childResult = await hooks.delegate(
      delegation.agent,
      delegation.title,
      delegation.instruction
    );
    results.push(
      `### ${delegation.agent} — ${delegation.title}\n${childResult}`
    );
    hooks.progress(0.35 + ((index + 1) / delegations.length) * 0.45);
  }
  ensureLive(hooks);

  let summary: string;
  try {
    summary = await complete(env, {
      model: hooks.model,
      system:
        "You are the Chief Agent. Combine specialist outputs into a concise handover. " +
        "Attribute each result. Do not add claims the specialists did not make, and state anything still unverified.",
      prompt: `Original goal:\n${task.instruction}\n\nSpecialist results:\n\n${results.join("\n\n")}`,
      maxTokens: 1400,
      signal: hooks.abort
    });
  } catch {
    summary = results.join("\n\n");
  }
  hooks.progress(1);
  return { status: "completed", result: summary };
}
