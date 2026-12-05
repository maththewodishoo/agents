import type { HarnessRun, MediaView, ResearchView } from "../shared";
import {
  availableModels,
  providerById,
  providerStatuses,
  complete
} from "../lib/ai";
import { encryptSecret, keyHint } from "../lib/crypto";
import { sessionSecret } from "../lib/auth";
import { id, logActivity, now } from "../lib/db";
import {
  commitFile,
  createBranch,
  getFile,
  githubStatus,
  listContents,
  listIssues,
  listRepos,
  openPullRequest
} from "../lib/github";
import {
  generateImage,
  generateSpeech,
  readMedia,
  saveMedia,
  transcribeAudio
} from "../lib/media";
import {
  ApiError,
  json,
  methodNotAllowed,
  optionalString,
  readJson,
  requireString
} from "../lib/http";
import { runResearch } from "../lib/research";

type MediaRow = {
  id: string;
  kind: "image" | "audio" | "video" | "file";
  prompt: string;
  model: string;
  mime: string;
  bytes: number;
  created_at: number;
  meta: string;
};

function mediaView(row: MediaRow): MediaView {
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(row.meta) as Record<string, unknown>;
  } catch {
    meta = {};
  }
  return {
    id: row.id,
    kind: row.kind,
    prompt: row.prompt,
    model: row.model,
    mime: row.mime,
    bytes: row.bytes,
    createdAt: row.created_at,
    url: `/api/media/${row.id}/raw`,
    meta
  };
}

export async function handleMedia(
  request: Request,
  env: Env,
  segments: string[]
): Promise<Response> {
  const action = segments[0] ?? "";
  const mediaId = segments[1] ?? "";

  if (action === "" && request.method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT id, kind, prompt, model, mime, bytes, created_at, meta FROM media ORDER BY created_at DESC LIMIT 100"
    ).all<MediaRow>();
    return json({ media: (rows.results ?? []).map(mediaView) });
  }

  if (action === "generate" && request.method === "POST") {
    const body = await readJson<{
      kind?: unknown;
      prompt?: unknown;
      text?: unknown;
      steps?: unknown;
    }>(request);
    const kind = requireString(body.kind, "Kind", 20);
    if (kind === "image") {
      const media = await generateImage(env, {
        prompt: requireString(body.prompt, "Prompt", 1000),
        steps: typeof body.steps === "number" ? body.steps : undefined
      });
      return json({ media });
    }
    if (kind === "speech") {
      const media = await generateSpeech(env, {
        text: requireString(body.text ?? body.prompt, "Text", 2000)
      });
      return json({ media });
    }
    if (kind === "video") {
      throw new ApiError(
        501,
        "Video generation is not available. Workers AI has no video model; connect a dedicated provider first."
      );
    }
    throw new ApiError(400, "kind must be image or speech.");
  }

  if (action === "transcribe" && request.method === "POST") {
    const form = await request.formData();
    const file = form.get("audio");
    if (!(file instanceof File))
      throw new ApiError(400, "Attach an audio file.");
    const result = await transcribeAudio(env, await file.arrayBuffer());
    return json({ media: result, transcript: result.transcript });
  }

  if (action === "upload" && request.method === "POST") {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "Attach a file.");
    if (file.size > 15_000_000) {
      throw new ApiError(413, "Uploads are limited to 15 MB.");
    }
    const kind: MediaView["kind"] = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("audio/")
        ? "audio"
        : file.type.startsWith("video/")
          ? "video"
          : "file";
    const media = await saveMedia(env, {
      kind,
      prompt: file.name,
      model: "upload",
      mime: file.type || "application/octet-stream",
      bytes: new Uint8Array(await file.arrayBuffer()),
      meta: { name: file.name, source: "upload" }
    });
    return json({ media }, { status: 201 });
  }

  if (action === "raw" && mediaId && request.method === "GET") {
    return readMedia(env, mediaId);
  }

  if (action && mediaId === "" && request.method === "DELETE") {
    const row = await env.DB.prepare("SELECT r2_key FROM media WHERE id = ?")
      .bind(action)
      .first<{ r2_key: string | null }>();
    if (!row) throw new ApiError(404, "Media not found.");
    if (row.r2_key && env.FILES) await env.FILES.delete(row.r2_key);
    await env.DB.prepare("DELETE FROM media WHERE id = ?").bind(action).run();
    return json({ ok: true });
  }

  return methodNotAllowed("GET, POST, DELETE");
}

export async function handleResearchCollection(
  request: Request,
  env: Env,
  segments: string[]
): Promise<Response> {
  const researchId = segments[0] ?? "";

  if (!researchId && request.method === "GET") {
    const rows = await env.DB.prepare(
      "SELECT * FROM research ORDER BY created_at DESC LIMIT 50"
    ).all<{
      id: string;
      question: string;
      summary: string;
      sources: string;
      model: string;
      created_at: number;
    }>();
    const research: ResearchView[] = (rows.results ?? []).map((row) => {
      let sources: ResearchView["sources"] = [];
      try {
        sources = JSON.parse(row.sources) as ResearchView["sources"];
      } catch {
        sources = [];
      }
      return {
        id: row.id,
        question: row.question,
        summary: row.summary,
        sources,
        model: row.model,
        createdAt: row.created_at
      };
    });
    return json({ research });
  }

  if (!researchId && request.method === "POST") {
    const body = await readJson<{
      question?: unknown;
      urls?: unknown;
      model?: unknown;
    }>(request);
    const question = requireString(body.question, "Question", 2000);
    const urls = Array.isArray(body.urls)
      ? body.urls
          .filter((url): url is string => typeof url === "string")
          .slice(0, 4)
      : [];
    const result = await runResearch(env, {
      question,
      urls,
      model: optionalString(body.model, "Model", 200) || env.ASSISTANT_MODEL
    });
    return json(result);
  }

  if (researchId && segments[1] === "export" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT * FROM research WHERE id = ?")
      .bind(researchId)
      .first<{
        question: string;
        summary: string;
        sources: string;
        model: string;
        created_at: number;
      }>();
    if (!row) throw new ApiError(404, "Research not found.");
    let sources: ResearchView["sources"] = [];
    try {
      sources = JSON.parse(row.sources) as ResearchView["sources"];
    } catch {
      sources = [];
    }
    const markdown = [
      `# ${row.question}`,
      "",
      `_Model: ${row.model} · ${new Date(row.created_at).toISOString()}_`,
      "",
      row.summary,
      "",
      "## Sources",
      ...sources.map(
        (source, index) =>
          `${index + 1}. [${source.title || source.url}](${source.url})`
      )
    ].join("\n");
    return new Response(markdown, {
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `attachment; filename="research-${researchId}.md"`,
        "cache-control": "no-store"
      }
    });
  }

  if (researchId && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM research WHERE id = ?")
      .bind(researchId)
      .run();
    return json({ ok: true });
  }

  return methodNotAllowed("GET, POST, DELETE");
}

export async function handleGithub(
  request: Request,
  env: Env,
  segments: string[]
): Promise<Response> {
  const action = segments[0] ?? "";

  if (action === "status" && request.method === "GET") {
    return json(await githubStatus(env));
  }

  if (action === "token") {
    if (request.method === "POST") {
      const body = await readJson<{ token?: unknown }>(request);
      const token = requireString(body.token, "Token", 400);
      const check = await fetch("https://api.github.com/user", {
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/vnd.github+json",
          "user-agent": "tj-autonomous-ai-studio"
        }
      });
      if (!check.ok) {
        throw new ApiError(
          400,
          `GitHub rejected that token (${check.status}). A fine-grained token with Contents, Pull requests and Issues access is enough.`
        );
      }
      const user = (await check.json()) as { login?: string };
      const encrypted = await encryptSecret(sessionSecret(env), token);
      await env.DB.prepare(
        "INSERT INTO provider_keys (provider, ciphertext, iv, hint, base_url, model, created_at, updated_at) VALUES ('github', ?, ?, ?, '', ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET ciphertext = excluded.ciphertext, iv = excluded.iv, hint = excluded.hint, model = excluded.model, updated_at = excluded.updated_at"
      )
        .bind(
          encrypted.ciphertext,
          encrypted.iv,
          keyHint(token),
          user.login ?? "",
          now(),
          now()
        )
        .run();
      await logActivity(env, {
        kind: "github",
        title: `GitHub connected as ${user.login ?? "token owner"}`,
        status: "success"
      });
      return json({ ok: true, login: user.login ?? "" });
    }
    if (request.method === "DELETE") {
      await env.DB.prepare(
        "DELETE FROM provider_keys WHERE provider = 'github'"
      ).run();
      return json({ ok: true });
    }
  }

  if (action === "repos" && request.method === "GET") {
    return json({ repos: await listRepos(env) });
  }

  if (action === "contents" && request.method === "GET") {
    const params = new URL(request.url).searchParams;
    const repo = requireString(params.get("repo"), "Repository", 200);
    const entries = await listContents(
      env,
      repo,
      params.get("path") ?? "",
      params.get("ref") ?? undefined
    );
    return json({ entries });
  }

  if (action === "file" && request.method === "GET") {
    const params = new URL(request.url).searchParams;
    const repo = requireString(params.get("repo"), "Repository", 200);
    const path = requireString(params.get("path"), "Path", 800);
    const file = await getFile(env, repo, path, params.get("ref") ?? undefined);
    return json({ file });
  }

  if (action === "issues" && request.method === "GET") {
    const repo = requireString(
      new URL(request.url).searchParams.get("repo"),
      "Repository",
      200
    );
    return json({ issues: await listIssues(env, repo) });
  }

  if (action === "commit" && request.method === "POST") {
    const body = await readJson<{
      repo?: unknown;
      path?: unknown;
      content?: unknown;
      message?: unknown;
      branch?: unknown;
      confirm?: unknown;
    }>(request);
    if (body.confirm !== true) {
      throw new ApiError(
        400,
        "Committing writes to your repository. Confirm the action first."
      );
    }
    const repo = requireString(body.repo, "Repository", 200);
    const path = requireString(body.path, "Path", 800);
    const content = typeof body.content === "string" ? body.content : "";
    const message = requireString(body.message, "Commit message", 200);
    const result = await commitFile(env, {
      repo,
      path,
      content,
      message,
      branch: optionalString(body.branch, "Branch", 120) || undefined
    });
    await logActivity(env, {
      kind: "github",
      title: `Committed ${path} to ${repo}`,
      detail: result.commit,
      status: "success"
    });
    return json(result);
  }

  if (action === "branch" && request.method === "POST") {
    const body = await readJson<{
      repo?: unknown;
      from?: unknown;
      name?: unknown;
      confirm?: unknown;
    }>(request);
    if (body.confirm !== true) {
      throw new ApiError(400, "Branch creation needs confirmation.");
    }
    const result = await createBranch(env, {
      repo: requireString(body.repo, "Repository", 200),
      from: requireString(body.from, "Base branch", 200),
      name: requireString(body.name, "Branch name", 120)
    });
    return json(result);
  }

  if (action === "pull" && request.method === "POST") {
    const body = await readJson<{
      repo?: unknown;
      head?: unknown;
      base?: unknown;
      title?: unknown;
      body?: unknown;
      confirm?: unknown;
    }>(request);
    if (body.confirm !== true) {
      throw new ApiError(400, "Opening a pull request needs confirmation.");
    }
    const result = await openPullRequest(env, {
      repo: requireString(body.repo, "Repository", 200),
      head: requireString(body.head, "Head branch", 200),
      base: requireString(body.base, "Base branch", 200),
      title: requireString(body.title, "Title", 200),
      body: optionalString(body.body, "Body", 4000)
    });
    await logActivity(env, {
      kind: "github",
      title: `Pull request #${result.number} opened`,
      detail: result.url,
      status: "success"
    });
    return json(result);
  }

  return methodNotAllowed("GET, POST, DELETE");
}

export async function handleProviders(
  request: Request,
  env: Env,
  providerId: string
): Promise<Response> {
  if (request.method === "GET" && !providerId) {
    return json({
      providers: await providerStatuses(env),
      models: await availableModels(env)
    });
  }

  if (!providerId) return methodNotAllowed("GET");

  const definition = providerById(providerId);
  if (!definition) throw new ApiError(404, "Unknown provider.");
  if (definition.kind === "workers-ai") {
    throw new ApiError(
      400,
      "Workers AI uses the Worker's AI binding; there is no key to manage."
    );
  }

  if (request.method === "PUT") {
    const body = await readJson<{
      apiKey?: unknown;
      baseUrl?: unknown;
      model?: unknown;
    }>(request);
    const apiKey = requireString(body.apiKey, "API key", 600);
    const baseUrl = optionalString(body.baseUrl, "Base URL", 400);
    if (baseUrl && !/^https:\/\//.test(baseUrl)) {
      throw new ApiError(400, "Base URL must start with https://");
    }
    if (definition.id === "custom" && !baseUrl) {
      throw new ApiError(400, "A custom provider needs a base URL.");
    }
    const model = optionalString(body.model, "Model", 200);
    const encrypted = await encryptSecret(sessionSecret(env), apiKey);
    await env.DB.prepare(
      "INSERT INTO provider_keys (provider, ciphertext, iv, hint, base_url, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET ciphertext = excluded.ciphertext, iv = excluded.iv, hint = excluded.hint, base_url = excluded.base_url, model = excluded.model, updated_at = excluded.updated_at"
    )
      .bind(
        definition.id,
        encrypted.ciphertext,
        encrypted.iv,
        keyHint(apiKey),
        baseUrl,
        model || definition.defaultModel,
        now(),
        now()
      )
      .run();
    await logActivity(env, {
      kind: "provider",
      title: `${definition.name} key saved`,
      detail: keyHint(apiKey),
      status: "success"
    });
    return json({
      ok: true,
      providers: await providerStatuses(env),
      models: await availableModels(env)
    });
  }

  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM provider_keys WHERE provider = ?")
      .bind(definition.id)
      .run();
    return json({ ok: true, providers: await providerStatuses(env) });
  }

  return methodNotAllowed("PUT, DELETE");
}

export async function handleHarness(
  request: Request,
  env: Env,
  segments: string[]
): Promise<Response> {
  const action = segments[0] ?? "";

  if (action === "" && request.method === "GET") {
    const prompts = await env.DB.prepare(
      "SELECT p.*, (SELECT COUNT(*) FROM eval_runs r WHERE r.prompt_version_id = p.id) AS runs FROM prompt_versions p ORDER BY p.created_at DESC LIMIT 50"
    ).all<{
      id: string;
      name: string;
      body: string;
      version: number;
      notes: string;
      created_at: number;
      runs: number;
    }>();
    const promptRows = prompts.results ?? [];
    const scores = await env.DB.prepare(
      "SELECT prompt_version_id, cases, passed FROM eval_runs ORDER BY created_at DESC"
    ).all<{ prompt_version_id: string; cases: number; passed: number }>();
    const latestScore = new Map<string, number>();
    for (const row of scores.results ?? []) {
      if (latestScore.has(row.prompt_version_id)) continue;
      latestScore.set(
        row.prompt_version_id,
        row.cases > 0 ? Math.round((row.passed / row.cases) * 100) : 0
      );
    }
    const runs = await env.DB.prepare(
      "SELECT * FROM eval_runs ORDER BY created_at DESC LIMIT 30"
    ).all<{
      id: string;
      prompt_version_id: string;
      model: string;
      cases: number;
      passed: number;
      results: string;
      created_at: number;
    }>();
    const runViews: HarnessRun[] = (runs.results ?? []).map((row) => {
      let results: HarnessRun["results"] = [];
      try {
        results = JSON.parse(row.results) as HarnessRun["results"];
      } catch {
        results = [];
      }
      return {
        id: row.id,
        promptVersionId: row.prompt_version_id,
        model: row.model,
        cases: row.cases,
        passed: row.passed,
        createdAt: row.created_at,
        results
      };
    });
    return json({
      prompts: promptRows.map((row) => ({
        id: row.id,
        name: row.name,
        body: row.body,
        version: row.version,
        notes: row.notes,
        createdAt: row.created_at,
        runs: row.runs,
        lastScore: latestScore.get(row.id) ?? null
      })),
      runs: runViews
    });
  }

  if (action === "prompts" && request.method === "POST") {
    const body = await readJson<{
      name?: unknown;
      body?: unknown;
      notes?: unknown;
    }>(request);
    const name = requireString(body.name, "Name", 120);
    const promptBody = requireString(body.body, "Prompt", 8000);
    const notes = optionalString(body.notes, "Notes", 600);
    const existing = await env.DB.prepare(
      "SELECT MAX(version) AS version FROM prompt_versions WHERE name = ?"
    )
      .bind(name)
      .first<{ version: number | null }>();
    const version = (existing?.version ?? 0) + 1;
    const promptId = id();
    await env.DB.prepare(
      "INSERT INTO prompt_versions (id, name, body, version, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
      .bind(promptId, name, promptBody, version, notes, now())
      .run();
    return json({ id: promptId, version }, { status: 201 });
  }

  if (segments[0] === "prompts" && segments[1] && request.method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM eval_runs WHERE prompt_version_id = ?").bind(
        segments[1]
      ),
      env.DB.prepare("DELETE FROM prompt_versions WHERE id = ?").bind(
        segments[1]
      )
    ]);
    return json({ ok: true });
  }

  if (action === "run" && request.method === "POST") {
    const body = await readJson<{
      promptVersionId?: unknown;
      model?: unknown;
      cases?: unknown;
    }>(request);
    const promptId = requireString(body.promptVersionId, "Prompt version", 80);
    const prompt = await env.DB.prepare(
      "SELECT body FROM prompt_versions WHERE id = ?"
    )
      .bind(promptId)
      .first<{ body: string }>();
    if (!prompt) throw new ApiError(404, "Prompt version not found.");
    const rawCases = Array.isArray(body.cases) ? body.cases.slice(0, 10) : [];
    const cases = rawCases
      .filter(
        (entry): entry is { input: string; expected: string } =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as { input?: unknown }).input === "string"
      )
      .map((entry) => ({
        input: entry.input.slice(0, 2000),
        expected:
          typeof (entry as { expected?: unknown }).expected === "string"
            ? (entry as { expected: string }).expected.slice(0, 600)
            : ""
      }));
    if (cases.length === 0) {
      throw new ApiError(400, "Add at least one test case with an input.");
    }
    const model =
      optionalString(body.model, "Model", 200) || env.ASSISTANT_MODEL;
    const results: HarnessRun["results"] = [];
    for (const testCase of cases) {
      const output = await complete(env, {
        model,
        system: prompt.body,
        prompt: testCase.input,
        maxTokens: 900
      });
      const pass =
        testCase.expected.trim().length > 0 &&
        output.toLowerCase().includes(testCase.expected.trim().toLowerCase());
      results.push({
        input: testCase.input,
        expected: testCase.expected,
        output,
        pass,
        notes: pass
          ? "Output contains the expected phrase."
          : "Output did not contain the expected phrase."
      });
    }
    const passed = results.filter((result) => result.pass).length;
    const runId = id();
    await env.DB.prepare(
      "INSERT INTO eval_runs (id, prompt_version_id, model, cases, passed, results, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        runId,
        promptId,
        model,
        results.length,
        passed,
        JSON.stringify(results),
        now()
      )
      .run();
    await logActivity(env, {
      kind: "harness",
      title: `Prompt evaluated: ${passed}/${results.length} passed`,
      detail: model,
      status: passed === results.length ? "success" : "info"
    });
    return json({
      run: {
        id: runId,
        promptVersionId: promptId,
        model,
        cases: results.length,
        passed,
        createdAt: now(),
        results
      } satisfies HarnessRun
    });
  }

  return methodNotAllowed("GET, POST, DELETE");
}
