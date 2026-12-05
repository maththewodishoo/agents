import {
  assertLoginAllowed,
  authConfigured,
  clientIp,
  clearedSessionCookie,
  createSessionToken,
  isAuthenticated,
  recordLoginAttempt,
  sessionCookie,
  verifyPasscode
} from "../lib/auth";
import { ApiError, json, readJson, requireString } from "../lib/http";

export async function handleAuthStatus(
  request: Request,
  env: Env
): Promise<Response> {
  return json({
    configured: authConfigured(env),
    authenticated: await isAuthenticated(request, env)
  });
}

export async function handleLogin(
  request: Request,
  env: Env
): Promise<Response> {
  if (!authConfigured(env)) {
    return json(
      {
        error:
          "This deployment has no passcode yet. Set the APP_PASSCODE secret with `wrangler secret put APP_PASSCODE`, then reload.",
        configured: false
      },
      { status: 503 }
    );
  }
  const body = await readJson<{ passcode?: unknown }>(request);
  const passcode = requireString(body.passcode, "Passcode", 200);
  const ip = clientIp(request);
  await assertLoginAllowed(env, ip);

  const valid = await verifyPasscode(env, passcode);
  await recordLoginAttempt(env, ip, valid);
  if (!valid) {
    throw new ApiError(401, "That passcode is not correct.");
  }

  const token = await createSessionToken(env);
  return json(
    { ok: true },
    { headers: { "set-cookie": sessionCookie(request, token) } }
  );
}

export function handleLogout(request: Request): Response {
  return json(
    { ok: true },
    { headers: { "set-cookie": clearedSessionCookie(request) } }
  );
}

/** Adds a small per-isolate burst limiter for authenticated API traffic. */
const rateBuckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(request: Request): void {
  const key = clientIp(request);
  const current = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.reset < current) {
    rateBuckets.set(key, { count: 1, reset: current + 60_000 });
    return;
  }
  bucket.count += 1;
  if (bucket.count > 180) {
    throw new ApiError(429, "Too many requests. Slow down for a moment.");
  }
}
