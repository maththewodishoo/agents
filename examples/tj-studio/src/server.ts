import { routeAgentRequest } from "agents";
import { isAuthenticated } from "./lib/auth";
import { ensureSchema } from "./lib/db";
import { fail, isSameOrigin, json, withErrors } from "./lib/http";
import {
  handleAuthStatus,
  handleLogin,
  handleLogout,
  rateLimit
} from "./routes/auth";
import {
  handleActivity,
  handleAgentPerformance,
  handleAutomations,
  handleBootstrap,
  handleConversation,
  handleConversations,
  handleMemory,
  handleProject,
  handleProjectDeploy,
  handleProjectGenerate,
  handleProjectPreview,
  handleProjects
} from "./routes/app";
import {
  handleGithub,
  handleHarness,
  handleMedia,
  handleProviders,
  handleResearchCollection
} from "./routes/integrations";

export { Assistant } from "./agents/assistant";
export { StudioAgent } from "./agents/studio";

function segmentAfter(path: string, prefix: string): string[] {
  return path
    .slice(prefix.length)
    .split("/")
    .filter(Boolean)
    .map((segment) => decodeURIComponent(segment));
}

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/auth/status") return handleAuthStatus(request, env);
  if (path === "/api/auth/login" && request.method === "POST") {
    return handleLogin(request, env);
  }
  if (path === "/api/auth/logout" && request.method === "POST") {
    return handleLogout(request);
  }
  if (path.startsWith("/api/auth/")) return fail(404, "Unknown auth route.");

  if (!isSameOrigin(request)) {
    return fail(403, "Cross-site requests are not allowed.");
  }
  if (!(await isAuthenticated(request, env))) {
    return fail(401, "Sign in to continue.");
  }
  rateLimit(request);

  if (path === "/api/bootstrap") return handleBootstrap(env);
  if (path === "/api/activity") return handleActivity(request, env);
  if (path === "/api/agents/performance") return handleAgentPerformance(env);

  if (path === "/api/projects") return handleProjects(request, env);
  if (path.startsWith("/api/projects/")) {
    const segments = segmentAfter(path, "/api/projects/");
    const projectId = segments[0] ?? "";
    if (segments[1] === "generate") {
      return handleProjectGenerate(request, env, projectId);
    }
    if (segments[1] === "preview") return handleProjectPreview(env, projectId);
    if (segments[1] === "deploy") {
      return handleProjectDeploy(request, env, projectId);
    }
    return handleProject(request, env, projectId);
  }

  if (path === "/api/conversations") return handleConversations(request, env);
  if (path.startsWith("/api/conversations/")) {
    return handleConversation(
      request,
      env,
      segmentAfter(path, "/api/conversations/")[0] ?? ""
    );
  }

  if (path === "/api/memory") return handleMemory(request, env);
  if (path.startsWith("/api/memory/")) {
    return handleMemory(request, env, segmentAfter(path, "/api/memory/")[0]);
  }

  if (path === "/api/automations") return handleAutomations(request, env);
  if (path.startsWith("/api/automations/")) {
    return handleAutomations(
      request,
      env,
      segmentAfter(path, "/api/automations/")[0]
    );
  }

  if (path === "/api/media" || path.startsWith("/api/media/")) {
    return handleMedia(request, env, segmentAfter(path, "/api/media/"));
  }

  if (path === "/api/research" || path.startsWith("/api/research/")) {
    return handleResearchCollection(
      request,
      env,
      segmentAfter(path, "/api/research/")
    );
  }

  if (path === "/api/github" || path.startsWith("/api/github/")) {
    return handleGithub(request, env, segmentAfter(path, "/api/github/"));
  }

  if (path === "/api/providers" || path.startsWith("/api/providers/")) {
    return handleProviders(
      request,
      env,
      segmentAfter(path, "/api/providers/")[0] ?? ""
    );
  }

  if (path === "/api/harness" || path.startsWith("/api/harness/")) {
    return handleHarness(request, env, segmentAfter(path, "/api/harness/"));
  }

  return fail(404, "Unknown API route.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (
      !url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/agents/")
    ) {
      return new Response("Not found", { status: 404 });
    }

    return withErrors(async () => {
      await ensureSchema(env);

      if (url.pathname.startsWith("/agents/")) {
        if (!isSameOrigin(request)) {
          return fail(403, "Cross-site requests are not allowed.");
        }
        if (!(await isAuthenticated(request, env))) {
          return fail(401, "Sign in to continue.");
        }
        const routed = await routeAgentRequest(request, env);
        if (!routed) return fail(404, "Agent not found.");
        // A 101 handshake's headers are owned by the runtime; touching them (or
        // rebuilding the response) aborts the socket. Streamed responses (SSE,
        // get-messages) hand back immutable headers, which throw on set().
        // Harden only replies whose headers can still be written.
        if (routed.status !== 101) {
          try {
            routed.headers.set("x-content-type-options", "nosniff");
            routed.headers.set("referrer-policy", "no-referrer");
            routed.headers.set("x-frame-options", "DENY");
          } catch {
            // Headers already committed by a streaming body: return untouched.
          }
        }
        return routed;
      }

      const response = await api(request, env);
      const headers = new Headers(response.headers);
      headers.set("x-content-type-options", "nosniff");
      headers.set("referrer-policy", "no-referrer");
      headers.set("x-frame-options", "DENY");
      return new Response(response.body, {
        status: response.status,
        headers
      });
    }).then((response) => response);
  }
} satisfies ExportedHandler<Env>;

export function health(env: Env): Response {
  return json({
    ok: true,
    ai: typeof env.AI?.run === "function",
    storage: Boolean(env.FILES)
  });
}
