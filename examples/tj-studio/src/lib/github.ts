import type {
  GitHubEntry,
  GitHubFile,
  GitHubRepo,
  GitHubStatus
} from "../shared";
import { getProviderSecret } from "./ai";
import { ApiError } from "./http";

const API = "https://api.github.com";
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function assertRepo(repo: string): string {
  if (!REPO_PATTERN.test(repo) || repo.includes("..")) {
    throw new ApiError(400, "Repository must be in owner/name form.");
  }
  return repo;
}

export function assertRepoPath(path: string): string {
  const trimmed = path.replace(/^\/+/, "");
  if (trimmed.split("/").some((segment) => segment === "..")) {
    throw new ApiError(400, "Invalid repository path.");
  }
  return trimmed;
}

export async function githubToken(env: Env): Promise<string | null> {
  return getProviderSecret(env, "github");
}

async function githubFetch(
  env: Env,
  path: string,
  init: RequestInit = {},
  tokenOverride?: string
): Promise<Response> {
  const token = tokenOverride ?? (await githubToken(env));
  if (!token) {
    throw new ApiError(
      400,
      "GitHub is not connected. Add a fine-grained token in Settings → GitHub."
    );
  }
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  headers.set("accept", "application/vnd.github+json");
  headers.set("x-github-api-version", "2022-11-28");
  headers.set("user-agent", "tj-autonomous-ai-studio");
  if (init.body) headers.set("content-type", "application/json");
  return fetch(`${API}${path}`, { ...init, headers });
}

async function expectJson<T>(response: Response, action: string): Promise<T> {
  if (!response.ok) {
    const text = (await response.text()).slice(0, 400);
    throw new ApiError(
      response.status === 401 || response.status === 403 ? 403 : 502,
      `GitHub ${action} failed (${response.status}): ${text}`
    );
  }
  return (await response.json()) as T;
}

export async function githubStatus(env: Env): Promise<GitHubStatus> {
  const token = await githubToken(env);
  if (!token) {
    return { configured: false, login: "", scopes: "", error: "" };
  }
  try {
    const response = await githubFetch(env, "/user", {}, token);
    if (!response.ok) {
      return {
        configured: true,
        login: "",
        scopes: "",
        error: `Token rejected by GitHub (${response.status}). Replace it in Settings.`
      };
    }
    const user = (await response.json()) as { login?: string };
    return {
      configured: true,
      login: user.login ?? "",
      scopes: response.headers.get("x-oauth-scopes") ?? "fine-grained",
      error: ""
    };
  } catch (error) {
    return {
      configured: true,
      login: "",
      scopes: "",
      error: error instanceof Error ? error.message : "GitHub check failed."
    };
  }
}

export async function listRepos(env: Env): Promise<GitHubRepo[]> {
  const response = await githubFetch(
    env,
    "/user/repos?per_page=50&sort=updated&affiliation=owner,collaborator"
  );
  const data = await expectJson<
    {
      full_name: string;
      private: boolean;
      default_branch: string;
      updated_at: string;
      description: string | null;
    }[]
  >(response, "repository list");
  return data.map((repo) => ({
    fullName: repo.full_name,
    private: repo.private,
    defaultBranch: repo.default_branch,
    updatedAt: repo.updated_at,
    description: repo.description
  }));
}

export async function listContents(
  env: Env,
  repo: string,
  path: string,
  ref?: string
): Promise<GitHubEntry[]> {
  const cleanRepo = assertRepo(repo);
  const cleanPath = assertRepoPath(path);
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const response = await githubFetch(
    env,
    `/repos/${cleanRepo}/contents/${cleanPath}${query}`
  );
  if (response.status === 404) throw new ApiError(404, "Path not found.");
  const data = await expectJson<
    { name: string; path: string; type: string; size: number }[]
  >(response, "contents");
  if (!Array.isArray(data)) {
    throw new ApiError(400, "That path is a file, not a directory.");
  }
  return data.map((entry) => ({
    name: entry.name,
    path: entry.path,
    type:
      entry.type === "dir" ? "dir" : entry.type === "file" ? "file" : "other",
    size: entry.size
  }));
}

export async function getFile(
  env: Env,
  repo: string,
  path: string,
  ref?: string
): Promise<GitHubFile> {
  const cleanRepo = assertRepo(repo);
  const cleanPath = assertRepoPath(path);
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const response = await githubFetch(
    env,
    `/repos/${cleanRepo}/contents/${cleanPath}${query}`
  );
  if (response.status === 404) throw new ApiError(404, "File not found.");
  const data = await expectJson<{
    path: string;
    sha: string;
    size: number;
    content?: string;
    encoding?: string;
  }>(response, "file read");
  if (typeof data.content !== "string") {
    throw new ApiError(400, "That path is a directory.");
  }
  const decoded = atob(data.content.replace(/\n/g, ""));
  const bytes = Uint8Array.from(decoded, (char) => char.charCodeAt(0));
  const truncated = bytes.length > 400_000;
  const text = new TextDecoder().decode(
    truncated ? bytes.slice(0, 400_000) : bytes
  );
  return { path: data.path, sha: data.sha, content: text, truncated };
}

export async function listIssues(
  env: Env,
  repo: string
): Promise<{ number: number; title: string; state: string; url: string }[]> {
  const cleanRepo = assertRepo(repo);
  const response = await githubFetch(
    env,
    `/repos/${cleanRepo}/issues?state=open&per_page=25`
  );
  const data = await expectJson<
    { number: number; title: string; state: string; html_url: string }[]
  >(response, "issue list");
  return data
    .filter((issue) => !("pull_request" in issue))
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      state: issue.state,
      url: issue.html_url
    }));
}

function encodeContent(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function commitFile(
  env: Env,
  input: {
    repo: string;
    path: string;
    content: string;
    message: string;
    branch?: string;
  }
): Promise<{ commit: string; url: string }> {
  const repo = assertRepo(input.repo);
  const path = assertRepoPath(input.path);
  if (!input.message.trim())
    throw new ApiError(400, "A commit message is required.");

  // Include the current sha when the file already exists, as the API requires.
  let sha: string | undefined;
  const head = await githubFetch(
    env,
    `/repos/${repo}/contents/${path}${input.branch ? `?ref=${encodeURIComponent(input.branch)}` : ""}`
  );
  if (head.ok) {
    const existing = (await head.json()) as { sha?: string };
    sha = existing.sha;
  }

  const response = await githubFetch(env, `/repos/${repo}/contents/${path}`, {
    method: "PUT",
    body: JSON.stringify({
      message: input.message,
      content: encodeContent(input.content),
      branch: input.branch,
      ...(sha ? { sha } : {})
    })
  });
  const result = await expectJson<{
    commit: { sha: string; html_url: string };
  }>(response, "commit");
  return { commit: result.commit.sha, url: result.commit.html_url };
}

export async function createBranch(
  env: Env,
  input: { repo: string; from: string; name: string }
): Promise<{ ref: string; sha: string }> {
  const repo = assertRepo(input.repo);
  if (
    !/^[A-Za-z0-9._/-]{1,120}$/.test(input.name) ||
    input.name.includes("..")
  ) {
    throw new ApiError(400, "Invalid branch name.");
  }
  const base = await githubFetch(
    env,
    `/repos/${repo}/git/ref/heads/${encodeURIComponent(input.from)}`
  );
  const baseData = await expectJson<{ object: { sha: string } }>(
    base,
    "base branch lookup"
  );
  const response = await githubFetch(env, `/repos/${repo}/git/refs`, {
    method: "POST",
    body: JSON.stringify({
      ref: `refs/heads/${input.name}`,
      sha: baseData.object.sha
    })
  });
  const data = await expectJson<{ ref: string; object: { sha: string } }>(
    response,
    "branch creation"
  );
  return { ref: data.ref, sha: data.object.sha };
}

export async function openPullRequest(
  env: Env,
  input: {
    repo: string;
    head: string;
    base: string;
    title: string;
    body: string;
  }
): Promise<{ number: number; url: string }> {
  const repo = assertRepo(input.repo);
  const response = await githubFetch(env, `/repos/${repo}/pulls`, {
    method: "POST",
    body: JSON.stringify({
      head: input.head,
      base: input.base,
      title: input.title.slice(0, 200),
      body: input.body.slice(0, 10_000)
    })
  });
  const data = await expectJson<{ number: number; html_url: string }>(
    response,
    "pull request creation"
  );
  return { number: data.number, url: data.html_url };
}
