# TJ Autonomous AI Studio

A mobile-first, installable AI engineering studio built on the Cloudflare Agents
SDK: a streaming assistant, real specialist agents with approvals and logs, an AI
project builder, GitHub workspace, media studio, research workspace, persistent
memory and prompt evaluation.

Every screen reads real data. There are no seeded "online agents", no fabricated
success rates and no canned AI replies.

```
src/
  server.ts              Worker entry + authenticated API router
  agents/studio.ts       StudioAgent Durable Object (task queue, logs, approvals)
  agents/assistant.ts    Assistant (AIChatAgent, streaming + tools)
  lib/agents/           Agent definitions, pure planning helpers, runner
  lib/{ai,github,media,research,auth,db,crypto}.ts
  routes/               HTTP route handlers
  app/                  React client (screens, UI system, markdown renderer)
  styles.css            Phone-first design system
migrations/             D1 schema (also applied lazily on first request)
tests/                  Vitest unit tests for pure logic and security primitives
public/                 PWA manifest, service worker, icons, offline page
```

## What is genuinely functional

| Area       | Implementation                                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Assistant  | `AIChatAgent` + `useAgentChat`; streaming over WebSocket, D1-indexed conversations, model allowlist, attachments, voice input where the browser supports it    |
| Agents     | Durable Object task queue with steps, progress, cancellation, retry, logs, approval gates and structured results stored in D1                                  |
| Delegation | The Chief agent plans and hands subtasks to specialists; their results are attributed in the final handover                                                    |
| Builder    | Model-generated plan + files saved to D1, sandboxed live preview, modification passes, commit-to-GitHub deployment                                             |
| GitHub     | Token verified, AES-GCM encrypted at rest; repos, directories, files, issues, branches, commits and pull requests through the REST API                         |
| Media      | Workers AI text-to-image (flux-1-schnell, SDXL fallback), TTS (melotts), speech-to-text (whisper), R2 storage, uploads and downloads                           |
| Research   | SSRF-guarded page fetch, readable-text extraction, optional Tavily/Brave search, cited summaries, Markdown export                                              |
| Memory     | Full CRUD over project decisions, instructions and preferences; readable by the assistant and agents                                                           |
| Automation | D1 schedules plus a Durable Object alarm that checks due work every five minutes                                                                               |
| Evaluation | Versioned prompts, repeatable cases, stored outputs, pass rates and regression history                                                                         |
| Security   | Signed HttpOnly session cookie, passcode gate, login rate limiting, same-origin checks, encrypted provider keys, sandboxed previews, CSP on previews and media |

## What needs configuration

- **Workers AI** — available automatically once deployed (free daily allowance). In
  local development the `remote: true` binding needs `wrangler login`; without it the
  UI reports AI as unavailable rather than faking output.
- **GitHub** — needs a fine-grained token with Contents, Issues and Pull requests
  access. Add it in Settings → GitHub.
- **Web search** — optional Tavily or Brave key. Without one, research only fetches
  URLs you provide.
- **Code execution** — Workers cannot run Docker or arbitrary code. Set
  `EXEC_ENDPOINT` (an OpenHands-compatible runner) and `EXEC_TOKEN` to let the
  Testing agent send real runs. Until then it returns a static review clearly marked
  as unexecuted, and refuses to claim tests passed.
- **Video generation** — Workers AI has no video model. The UI says so. Adding a
  provider is a documented integration point in `src/lib/media.ts` / `src/lib/ai.ts`.
- **Other model providers** — OpenAI, OpenRouter, Anthropic, Gemini and any
  OpenAI-compatible endpoint can be configured server-side. Workers AI remains the
  only provider that needs no key.

## Harness² note

The Evaluation screen is **inspired by** [google-research/harness2](https://github.com/google-research/harness2)
but is an independent implementation. It does not import or run Harness², and
Harness² is not a model. Scores come from a documented substring check against a
stored expected phrase; every output is persisted for review.

## Local development

```bash
cd examples/tj-studio
pnpm install                      # from the repo root if not already installed

# One-time local secrets (never commit this file):
printf 'APP_PASSCODE=local-dev-passcode\nSESSION_SECRET=%s\n' "$(openssl rand -hex 24)" > .dev.vars

pnpm start                        # Vite dev server + Workers runtime
```

Open the printed URL, sign in with `local-dev-passcode`. The D1 schema is applied
automatically on first request, so no migration step is needed locally.

Useful checks:

```bash
pnpm test        # unit tests (planning, auth, encryption, origin checks)
pnpm build       # production bundle + Worker validation
```

## Deploy to Cloudflare

```bash
cd examples/tj-studio

# 1. Persistent database
wrangler d1 create tj-ai-studio
#    Copy the printed database_id into wrangler.jsonc

# 2. Media bucket (optional but recommended)
wrangler r2 bucket create tj-ai-studio-media

# 3. Secrets you choose
wrangler secret put APP_PASSCODE      # the studio passcode
wrangler secret put SESSION_SECRET    # random 32+ characters

# 4. Schema (the Worker also applies it safely on first request)
wrangler d1 migrations apply tj-ai-studio --remote

# 5. Ship
pnpm deploy
```

Deployment targets the Workers Free plan. Workers AI usage draws on your account's
free daily allocation; D1, R2 and Durable Objects have free tiers. No paid service is
required for the studio to start, and this repository enables no billing.

Optional secrets: `EXEC_ENDPOINT`, `EXEC_TOKEN`. Optional vars live in
`wrangler.jsonc` (`ASSISTANT_MODEL`).

### Install as an app

iOS Safari → Share → Add to Home Screen. Android Chrome → Install app. The manifest,
maskable icons, Apple touch icon, splash and offline shell are included. Offline
mode shows a cached shell and status page; agents and AI need connectivity.

## API shape (all behind the session cookie)

```
GET  /api/auth/status          POST /api/auth/login   POST /api/auth/logout
GET  /api/bootstrap
GET/POST /api/projects         GET/PATCH/DELETE /api/projects/:id
POST /api/projects/:id/generate | /preview (GET) | /deploy
GET/POST /api/conversations    PATCH/DELETE /api/conversations/:id
GET/POST /api/memory           PATCH/DELETE /api/memory/:id?all=1
GET  /api/activity             GET /api/agents/performance
GET/POST /api/automations      PATCH/DELETE /api/automations/:id
GET/POST /api/media/...        generate | transcribe | upload | :id/raw
GET/POST /api/research         GET /api/research/:id/export
GET  /api/github/...           status | repos | contents | file | issues
POST /api/github/token | commit | branch | pull
GET/POST /api/providers/:id?   PUT/DELETE for keys
GET/POST /api/harness/...      prompts | run
WS   /agents/studio-agent/studio, /agents/assistant/:conversationId
```

Runtime-scoped work (agent tasks, chat streams, model choice) lives in Durable
Objects; everything durable for the dashboard lives in D1.

## Known limitations

- Browser automation is static HTTP fetch, not a JavaScript browser: no logins,
  clicks or screenshotting. A CDP browser binding would be the integration point.
- Image-to-image, image editing and video generation are not provided by Workers AI
  and are not simulated.
- The builder's preview inlines local CSS/JS into `index.html`; generated apps that
  need a server or a build step will not fully run in the sandbox.
- The offline shell is cached, but there is no offline data store or outbox.
- The Vite dev server starts without Cloudflare credentials (`remoteBindings: false`),
  so Workers AI, media models and Durable Object alarms cannot run there and the studio
  reports that honestly. To run AI locally, run `wrangler login`, set `remoteBindings: true`
  and `remote: true` in `vite.config.ts`, then restart the dev server (or `wrangler dev --remote`).
- WebSocket upgrades can be blocked by third-party preview tunnels or HTTP-only proxies.
  The chat and agent panels then stay in a connecting state even though the pages and REST
  APIs work. Both streams were verified against the Worker directly (`101` + state sync);
  use a deployed Worker or a local browser for live streaming.
- Agent execution runs inside the Durable Object's lifetime. Long model calls rely on
  the platform keeping the object alive; partial progress is persisted and visible.
