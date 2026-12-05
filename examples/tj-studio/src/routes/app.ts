import type {
  ActivityView,
  Bootstrap,
  MemoryView,
  ProjectView
} from "../shared";
import { definitionViews } from "../lib/agents/definitions";
import { parseFileBlocks } from "../lib/agents/plan";
import { availableModels, complete, providerStatuses } from "../lib/ai";
import { id, logActivity, now } from "../lib/db";
import { commitFile, githubToken } from "../lib/github";
import {
  ApiError,
  json,
  methodNotAllowed,
  optionalString,
  readJson,
  requireString
} from "../lib/http";

type ProjectRow = {
  id: string;
  name: string;
  description: string;
  kind: string;
  status: string;
  plan: string;
  preview_html: string | null;
  repo: string | null;
  model: string | null;
  created_at: number;
  updated_at: number;
};

type FileRow = {
  project_id: string;
  path: string;
  content: string;
  updated_at: number;
};

function toProject(
  row: ProjectRow,
  files: { path: string; content: string; updatedAt: number }[]
): ProjectView {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    kind: row.kind,
    status: row.status,
    plan: row.plan,
    previewHtml: row.preview_html,
    repo: row.repo,
    model: row.model,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    files
  };
}

export async function listProjects(env: Env): Promise<ProjectView[]> {
  const projects = await env.DB.prepare(
    "SELECT * FROM projects ORDER BY updated_at DESC LIMIT 30"
  ).all<ProjectRow>();
  const rows = projects.results ?? [];
  if (rows.length === 0) return [];
  const files = await env.DB.prepare(
    "SELECT project_id, path, content, updated_at FROM project_files ORDER BY path"
  ).all<FileRow>();
  const grouped = new Map<string, ProjectView["files"]>();
  for (const file of files.results ?? []) {
    const list = grouped.get(file.project_id) ?? [];
    list.push({
      path: file.path,
      content: file.content,
      updatedAt: file.updated_at
    });
    grouped.set(file.project_id, list);
  }
  return rows.map((row) => toProject(row, grouped.get(row.id) ?? []));
}

async function getProject(env: Env, projectId: string): Promise<ProjectView> {
  const row = await env.DB.prepare("SELECT * FROM projects WHERE id = ?")
    .bind(projectId)
    .first<ProjectRow>();
  if (!row) throw new ApiError(404, "Project not found.");
  const files = await env.DB.prepare(
    "SELECT path, content, updated_at FROM project_files WHERE project_id = ? ORDER BY path"
  )
    .bind(projectId)
    .all<{ path: string; content: string; updated_at: number }>();
  return toProject(
    row,
    (files.results ?? []).map((file) => ({
      path: file.path,
      content: file.content,
      updatedAt: file.updated_at
    }))
  );
}

export async function handleBootstrap(env: Env): Promise<Response> {
  const [
    projectCount,
    taskCount,
    providers,
    models,
    projects,
    activity,
    memory,
    conversations,
    github
  ] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS count FROM projects").first<{
      count: number;
    }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM task_history WHERE status = 'completed'"
    ).first<{ count: number }>(),
    providerStatuses(env),
    availableModels(env),
    listProjects(env),
    env.DB.prepare(
      "SELECT * FROM activity ORDER BY created_at DESC LIMIT 25"
    ).all<{
      id: string;
      kind: string;
      title: string;
      detail: string;
      status: string;
      created_at: number;
    }>(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM memory").first<{
      count: number;
    }>(),
    env.DB.prepare(
      "SELECT id, title, model, updated_at FROM conversations ORDER BY updated_at DESC LIMIT 25"
    ).all<{
      id: string;
      title: string;
      model: string;
      updated_at: number;
    }>(),
    githubToken(env)
  ]);

  const searchConfigured = providers.some(
    (provider) =>
      (provider.id === "tavily" || provider.id === "brave") &&
      provider.configured
  );
  const githubProvider = providers.find((provider) => provider.id === "github");
  const capabilities = [
    {
      id: "workers-ai",
      label: "Workers AI (free allowance)",
      available: typeof env.AI?.run === "function",
      detail:
        typeof env.AI?.run === "function"
          ? "Assistant, agents, research and media use the AI binding."
          : "No AI binding in this runtime."
    },
    {
      id: "storage",
      label: "Media storage (R2)",
      available: Boolean(env.FILES),
      detail: env.FILES
        ? "Generated and uploaded media is stored in R2."
        : "No R2 binding: media is returned inline and large files are refused."
    },
    {
      id: "github",
      label: "GitHub",
      available: Boolean(github),
      detail: github
        ? "Token stored encrypted server-side."
        : "Connect a token in Settings → GitHub."
    },
    {
      id: "execution",
      label: "Code execution backend",
      available: Boolean(env.EXEC_ENDPOINT),
      detail: env.EXEC_ENDPOINT
        ? "Testing agent sends runs to the configured remote endpoint."
        : "Not configured. Workers alone cannot run Docker or arbitrary code."
    },
    {
      id: "search",
      label: "Web search provider",
      available: searchConfigured,
      detail: searchConfigured
        ? "Research can search the web."
        : "Optional: add a Tavily or Brave key, or research explicit URLs."
    },
    {
      id: "video",
      label: "Video generation",
      available: false,
      detail:
        "Workers AI has no video model. Connect a dedicated provider to enable it."
    }
  ];

  const body: Bootstrap = {
    stats: {
      models: models.length,
      projects: projectCount?.count ?? 0,
      agents: definitionViews().length,
      completedTasks: taskCount?.count ?? 0
    },
    agents: definitionViews(),
    models,
    projects,
    activity: (activity.results ?? []).map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      detail: row.detail,
      status: row.status,
      createdAt: row.created_at
    })) satisfies ActivityView[],
    providers,
    capabilities,
    memoryCount: memory?.count ?? 0,
    conversations: (conversations.results ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      model: row.model,
      updatedAt: row.updated_at
    })),
    assistantModel: env.ASSISTANT_MODEL
  };
  void githubProvider;
  return json(body);
}

export async function handleProjects(
  request: Request,
  env: Env
): Promise<Response> {
  if (request.method === "GET") {
    return json({ projects: await listProjects(env) });
  }
  if (request.method !== "POST") return methodNotAllowed("GET, POST");

  const body = await readJson<{
    name?: unknown;
    description?: unknown;
    kind?: unknown;
  }>(request);
  const name = requireString(body.name, "Project name", 120);
  const description = optionalString(body.description, "Description", 4000);
  const kind = ["website", "app", "api", "other"].includes(String(body.kind))
    ? String(body.kind)
    : "website";
  const projectId = id();
  const timestamp = now();
  await env.DB.prepare(
    "INSERT INTO projects (id, name, description, kind, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'planning', ?, ?)"
  )
    .bind(projectId, name, description, kind, timestamp, timestamp)
    .run();
  await logActivity(env, {
    kind: "project",
    title: `Project created: ${name}`,
    detail: description.slice(0, 160),
    status: "success"
  });
  return json({ project: await getProject(env, projectId) }, { status: 201 });
}

export async function handleProject(
  request: Request,
  env: Env,
  projectId: string
): Promise<Response> {
  if (request.method === "GET") {
    return json({ project: await getProject(env, projectId) });
  }
  if (request.method === "PATCH") {
    const body = await readJson<{
      name?: unknown;
      description?: unknown;
      status?: unknown;
    }>(request);
    const existing = await getProject(env, projectId);
    const name =
      body.name === undefined
        ? existing.name
        : requireString(body.name, "Project name", 120);
    const description =
      body.description === undefined
        ? existing.description
        : optionalString(body.description, "Description", 4000);
    const status =
      body.status === undefined
        ? existing.status
        : requireString(body.status, "Status", 40);
    await env.DB.prepare(
      "UPDATE projects SET name = ?, description = ?, status = ?, updated_at = ? WHERE id = ?"
    )
      .bind(name, description, status, now(), projectId)
      .run();
    return json({ project: await getProject(env, projectId) });
  }
  if (request.method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM project_files WHERE project_id = ?").bind(
        projectId
      ),
      env.DB.prepare("DELETE FROM projects WHERE id = ?").bind(projectId)
    ]);
    await logActivity(env, {
      kind: "project",
      title: "Project deleted",
      detail: projectId,
      status: "info"
    });
    return json({ ok: true });
  }
  return methodNotAllowed("GET, PATCH, DELETE");
}

const BUILDER_SYSTEM = [
  "You are an application builder inside a personal AI engineering studio.",
  "Given a description, produce: (1) a short implementation plan, (2) complete files.",
  "Every code block must start with the file path on its own first line.",
  "For website projects always include a self-contained index.html that works with no build step; put CSS and JS in separate files or inline them.",
  "No placeholders, no TODOs, no invented API responses. If something needs a backend, say what it is.",
  "Keep the plan under 200 words."
].join(" ");

export async function handleProjectGenerate(
  request: Request,
  env: Env,
  projectId: string
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const project = await getProject(env, projectId);
  const body = await readJson<{ instruction?: unknown; model?: unknown }>(
    request
  );
  const instruction = requireString(body.instruction, "Instruction", 8000);
  const model =
    optionalString(body.model, "Model", 200) ||
    project.model ||
    env.ASSISTANT_MODEL;

  const existingFiles = project.files
    .map((file) => `--- ${file.path} ---\n${file.content.slice(0, 3000)}`)
    .join("\n\n");

  const answer = await complete(env, {
    model,
    system: BUILDER_SYSTEM,
    prompt: [
      `Project: ${project.name} (${project.kind})`,
      project.description ? `Description: ${project.description}` : "",
      existingFiles ? `Existing files:\n${existingFiles}` : "",
      `Request: ${instruction}`
    ]
      .filter(Boolean)
      .join("\n\n"),
    maxTokens: 4000
  });

  const blocks = parseFileBlocks(answer);
  const timestamp = now();
  for (const block of blocks) {
    await env.DB.prepare(
      "INSERT INTO project_files (id, project_id, path, content, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(project_id, path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at"
    )
      .bind(id(), projectId, block.path, block.content, timestamp)
      .run();
  }

  const files = blocks.map((block) => ({
    path: block.path,
    content: block.content,
    updatedAt: timestamp
  }));
  const mergedFiles = [
    ...project.files.filter(
      (file) => !files.some((created) => created.path === file.path)
    ),
    ...files
  ];
  const preview = buildPreview(mergedFiles);
  const plan = answer.split("```")[0]?.trim().slice(0, 4000) || "";

  await env.DB.prepare(
    "UPDATE projects SET plan = ?, preview_html = ?, model = ?, status = ?, updated_at = ? WHERE id = ?"
  )
    .bind(
      plan,
      preview,
      model,
      files.length > 0 ? "built" : project.status,
      timestamp,
      projectId
    )
    .run();

  await logActivity(env, {
    kind: "build",
    title: `${project.name}: generated ${files.length} file(s)`,
    detail: instruction.slice(0, 160),
    status: files.length > 0 ? "success" : "error"
  });

  return json({
    project: await getProject(env, projectId),
    answer,
    savedFiles: files.map((file) => file.path)
  });
}

/** Inlines local CSS/JS into index.html so the preview runs without a server. */
export function buildPreview(
  files: { path: string; content: string }[]
): string | null {
  const index = files.find((file) => /(^|\/)index\.html$/.test(file.path));
  if (!index) return null;
  let html = index.content;
  for (const file of files) {
    const name = file.path.split("/").pop();
    if (!name) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (file.path.endsWith(".css")) {
      html = html.replace(
        new RegExp(`<link[^>]*href=["'](?:\\./)?${escaped}["'][^>]*>`, "gi"),
        `<style>\n${file.content}\n</style>`
      );
    } else if (file.path.endsWith(".js")) {
      html = html.replace(
        new RegExp(
          `<script[^>]*src=["'](?:\\./)?${escaped}["'][^>]*>\\s*</script>`,
          "gi"
        ),
        `<script>\n${file.content}\n</script>`
      );
    }
  }
  return html;
}

export async function handleProjectPreview(
  env: Env,
  projectId: string
): Promise<Response> {
  const project = await getProject(env, projectId);
  const html = buildPreview(project.files) ?? project.previewHtml;
  if (!html) {
    return new Response(
      "<!doctype html><meta charset=utf-8><body style='font:16px -apple-system;background:#05070f;color:#cfe2ff;padding:32px'>" +
        "<h1>No preview yet</h1><p>Generate a project with an index.html to see it here.</p></body>",
      {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store"
        }
      }
    );
  }
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy":
        "sandbox allow-scripts allow-forms; default-src 'none'; img-src data: https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data: https:; media-src data: https:",
      "x-content-type-options": "nosniff"
    }
  });
}

export async function handleProjectDeploy(
  request: Request,
  env: Env,
  projectId: string
): Promise<Response> {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const project = await getProject(env, projectId);
  if (project.files.length === 0) {
    throw new ApiError(400, "Generate files before deploying to GitHub.");
  }
  const body = await readJson<{
    repo?: unknown;
    branch?: unknown;
    message?: unknown;
    confirm?: unknown;
  }>(request);
  if (body.confirm !== true) {
    throw new ApiError(
      400,
      "Deployment writes to your repository. Confirm the action to continue."
    );
  }
  const repo = requireString(body.repo, "Repository", 200);
  const branch = optionalString(body.branch, "Branch", 120) || undefined;
  const message =
    optionalString(body.message, "Commit message", 200) ||
    `TJ Studio: ${project.name}`;

  const commits: string[] = [];
  for (const file of project.files) {
    const result = await commitFile(env, {
      repo,
      path: file.path,
      content: file.content,
      message,
      branch
    });
    commits.push(result.url);
  }
  await env.DB.prepare(
    "UPDATE projects SET repo = ?, status = 'deployed', updated_at = ? WHERE id = ?"
  )
    .bind(repo, now(), projectId)
    .run();
  await logActivity(env, {
    kind: "deploy",
    title: `${project.name}: ${commits.length} file(s) committed to ${repo}`,
    detail: commits[0] ?? "",
    status: "success"
  });
  return json({ ok: true, commits, project: await getProject(env, projectId) });
}

export async function handleConversations(
  request: Request,
  env: Env
): Promise<Response> {
  if (request.method === "GET") {
    const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    const like = `%${query.replace(/[%_]/g, "")}%`;
    const rows = await env.DB.prepare(
      "SELECT id, title, model, updated_at FROM conversations WHERE title LIKE ?1 ORDER BY updated_at DESC LIMIT 40"
    )
      .bind(like)
      .all<{ id: string; title: string; model: string; updated_at: number }>();
    return json({
      conversations: (rows.results ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        model: row.model,
        updatedAt: row.updated_at
      }))
    });
  }
  if (request.method !== "POST") return methodNotAllowed("GET, POST");
  const body = await readJson<{ title?: unknown }>(request);
  const title =
    optionalString(body.title, "Title", 120) ||
    `Conversation ${new Date().toLocaleString("en-GB")}`;
  const conversationId = crypto.randomUUID();
  const timestamp = now();
  await env.DB.prepare(
    "INSERT INTO conversations (id, title, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
  )
    .bind(conversationId, title, env.ASSISTANT_MODEL, timestamp, timestamp)
    .run();
  return json({ conversation: { id: conversationId, title } }, { status: 201 });
}

export async function handleConversation(
  request: Request,
  env: Env,
  conversationId: string
): Promise<Response> {
  if (request.method === "PATCH") {
    const body = await readJson<{ title?: unknown }>(request);
    const title = requireString(body.title, "Title", 120);
    await env.DB.prepare(
      "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?"
    )
      .bind(title, now(), conversationId)
      .run();
    return json({ ok: true });
  }
  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM conversations WHERE id = ?")
      .bind(conversationId)
      .run();
    return json({ ok: true });
  }
  return methodNotAllowed("PATCH, DELETE");
}

export async function handleMemory(
  request: Request,
  env: Env,
  memoryId?: string
): Promise<Response> {
  if (request.method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT * FROM memory ORDER BY pinned DESC, updated_at DESC LIMIT 200"
    ).all<{
      id: string;
      scope: string;
      kind: string;
      title: string;
      content: string;
      pinned: number;
      created_at: number;
      updated_at: number;
    }>();
    const memories: MemoryView[] = (rows.results ?? []).map((row) => ({
      id: row.id,
      scope: row.scope,
      kind: row.kind,
      title: row.title,
      content: row.content,
      pinned: row.pinned === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
    return json({ memories });
  }

  if (request.method === "POST") {
    const body = await readJson<{
      title?: unknown;
      content?: unknown;
      kind?: unknown;
      scope?: unknown;
    }>(request);
    const title = requireString(body.title, "Title", 160);
    const content = requireString(body.content, "Content", 8000);
    const kind = optionalString(body.kind, "Kind", 40) || "note";
    const scope = optionalString(body.scope, "Scope", 80) || "studio";
    const memoryId2 = id();
    const timestamp = now();
    await env.DB.prepare(
      "INSERT INTO memory (id, scope, kind, title, content, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)"
    )
      .bind(memoryId2, scope, kind, title, content, timestamp, timestamp)
      .run();
    await logActivity(env, {
      kind: "memory",
      title: `Memory saved: ${title}`,
      detail: kind,
      status: "success"
    });
    return json({ id: memoryId2 }, { status: 201 });
  }

  if (request.method === "PATCH" && memoryId) {
    const body = await readJson<{
      title?: unknown;
      content?: unknown;
      kind?: unknown;
      pinned?: unknown;
    }>(request);
    const existing = await env.DB.prepare("SELECT * FROM memory WHERE id = ?")
      .bind(memoryId)
      .first<{
        title: string;
        content: string;
        kind: string;
        pinned: number;
      }>();
    if (!existing) throw new ApiError(404, "Memory not found.");
    const title =
      body.title === undefined
        ? existing.title
        : requireString(body.title, "Title", 160);
    const content =
      body.content === undefined
        ? existing.content
        : requireString(body.content, "Content", 8000);
    const kind =
      body.kind === undefined
        ? existing.kind
        : optionalString(body.kind, "Kind", 40) || existing.kind;
    const pinned =
      typeof body.pinned === "boolean"
        ? body.pinned
          ? 1
          : 0
        : existing.pinned;
    await env.DB.prepare(
      "UPDATE memory SET title = ?, content = ?, kind = ?, pinned = ?, updated_at = ? WHERE id = ?"
    )
      .bind(title, content, kind, pinned, now(), memoryId)
      .run();
    return json({ ok: true });
  }

  if (request.method === "DELETE") {
    const clearAll = new URL(request.url).searchParams.get("all") === "1";
    if (clearAll) {
      await env.DB.prepare("DELETE FROM memory").run();
      await logActivity(env, {
        kind: "memory",
        title: "All studio memory cleared",
        status: "info"
      });
      return json({ ok: true, cleared: "all" });
    }
    if (!memoryId) throw new ApiError(400, "Memory id is required.");
    await env.DB.prepare("DELETE FROM memory WHERE id = ?")
      .bind(memoryId)
      .run();
    return json({ ok: true });
  }

  return methodNotAllowed("GET, POST, PATCH, DELETE");
}

export async function handleActivity(
  request: Request,
  env: Env
): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const rows = await env.DB.prepare(
    "SELECT * FROM activity ORDER BY created_at DESC LIMIT 100"
  ).all<{
    id: string;
    kind: string;
    title: string;
    detail: string;
    status: string;
    created_at: number;
  }>();
  const tasks = await env.DB.prepare(
    "SELECT id, agent, title, status, created_at, finished_at FROM task_history ORDER BY created_at DESC LIMIT 50"
  ).all<{
    id: string;
    agent: string;
    title: string;
    status: string;
    created_at: number;
    finished_at: number | null;
  }>();
  return json({
    activity: rows.results ?? [],
    taskHistory: tasks.results ?? []
  });
}

export async function handleAgentPerformance(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    "SELECT agent, status, COUNT(*) AS count, AVG(COALESCE(finished_at, created_at) - created_at) AS avg_ms FROM task_history GROUP BY agent, status"
  ).all<{
    agent: string;
    status: string;
    count: number;
    avg_ms: number | null;
  }>();
  const byAgent = new Map<
    string,
    {
      agent: string;
      total: number;
      completed: number;
      failed: number;
      avgMs: number;
    }
  >();
  for (const row of rows.results ?? []) {
    const entry = byAgent.get(row.agent) ?? {
      agent: row.agent,
      total: 0,
      completed: 0,
      failed: 0,
      avgMs: 0
    };
    entry.total += row.count;
    if (row.status === "completed") entry.completed += row.count;
    if (row.status === "failed") entry.failed += row.count;
    entry.avgMs = Math.round(row.avg_ms ?? 0);
    byAgent.set(row.agent, entry);
  }
  return json({ performance: [...byAgent.values()] });
}

export async function handleAutomations(
  request: Request,
  env: Env,
  automationId?: string
): Promise<Response> {
  if (request.method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT * FROM automations ORDER BY created_at DESC"
    ).all<{
      id: string;
      name: string;
      instruction: string;
      agent: string;
      interval_minutes: number;
      enabled: number;
      last_run_at: number | null;
      created_at: number;
    }>();
    return json({
      automations: (rows.results ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        instruction: row.instruction,
        agent: row.agent,
        intervalMinutes: row.interval_minutes,
        enabled: row.enabled === 1,
        lastRunAt: row.last_run_at,
        createdAt: row.created_at
      }))
    });
  }

  if (request.method === "POST") {
    const body = await readJson<{
      name?: unknown;
      instruction?: unknown;
      agent?: unknown;
      intervalMinutes?: unknown;
    }>(request);
    const name = requireString(body.name, "Name", 120);
    const instruction = requireString(body.instruction, "Instruction", 4000);
    const agent = requireString(body.agent, "Agent", 40);
    const interval = Number(body.intervalMinutes);
    if (!Number.isFinite(interval) || interval < 5 || interval > 10_080) {
      throw new ApiError(400, "Interval must be between 5 and 10080 minutes.");
    }
    const newId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO automations (id, name, instruction, agent, interval_minutes, enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
    )
      .bind(newId, name, instruction, agent, Math.round(interval), now())
      .run();
    await logActivity(env, {
      kind: "automation",
      title: `Automation created: ${name}`,
      detail: `Every ${Math.round(interval)} minutes · ${agent}`,
      status: "success"
    });
    return json({ id: newId }, { status: 201 });
  }

  if (request.method === "PATCH" && automationId) {
    const body = await readJson<{ enabled?: unknown }>(request);
    if (typeof body.enabled !== "boolean") {
      throw new ApiError(400, "enabled must be a boolean.");
    }
    await env.DB.prepare("UPDATE automations SET enabled = ? WHERE id = ?")
      .bind(body.enabled ? 1 : 0, automationId)
      .run();
    return json({ ok: true });
  }

  if (request.method === "DELETE" && automationId) {
    await env.DB.prepare("DELETE FROM automations WHERE id = ?")
      .bind(automationId)
      .run();
    return json({ ok: true });
  }

  return methodNotAllowed("GET, POST, PATCH, DELETE");
}
