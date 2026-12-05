import { ApiError } from "./http";
import {
  decodeJson,
  fromBase64Url,
  hmacSign,
  randomToken,
  safeEqual,
  toBase64Url
} from "./crypto";

export const SESSION_COOKIE = "tj_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

type SessionPayload = {
  sub: "owner";
  iat: number;
  exp: number;
  jti: string;
};

export function authConfigured(env: Env): boolean {
  return typeof env.APP_PASSCODE === "string" && env.APP_PASSCODE.length >= 4;
}

/** Falls back to a passcode-derived secret so one configured secret is enough. */
export function sessionSecret(env: Env): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) {
    return env.SESSION_SECRET;
  }
  return `tj-studio-session:${env.APP_PASSCODE ?? "unconfigured"}`;
}

function parseCookies(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) cookies.set(name, value);
  }
  return cookies;
}

export async function createSessionToken(env: Env): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: "owner",
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
    jti: randomToken(12)
  };
  const encoded = toBase64Url(
    new TextEncoder().encode(JSON.stringify(payload))
  );
  const signature = await hmacSign(sessionSecret(env), encoded);
  return `${encoded}.${signature}`;
}

export async function verifySessionToken(
  env: Env,
  token: string
): Promise<SessionPayload | null> {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  const expected = await hmacSign(sessionSecret(env), encoded);
  if (!(await safeEqual(signature, expected))) return null;
  const payload = decodeJson<SessionPayload>(
    new TextDecoder().decode(fromBase64Url(encoded))
  );
  if (!payload || payload.sub !== "owner") return null;
  if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) {
    return null;
  }
  return payload;
}

export async function isAuthenticated(
  request: Request,
  env: Env
): Promise<boolean> {
  const token = parseCookies(request.headers.get("cookie")).get(SESSION_COOKIE);
  if (!token) return false;
  return (await verifySessionToken(env, token)) !== null;
}

/**
 * True when the browser reached us over HTTPS, including through a proxy that
 * terminates TLS and forwards the original scheme.
 */
export function isSecureRequest(request: Request): boolean {
  if (new URL(request.url).protocol === "https:") return true;
  return request.headers.get("x-forwarded-proto") === "https";
}

export function sessionCookie(request: Request, token: string): string {
  const secure = isSecureRequest(request) ? "; Secure" : "";
  return (
    [
      `${SESSION_COOKIE}=${token}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${SESSION_TTL_SECONDS}`
    ].join("; ") + secure
  );
}

export function clearedSessionCookie(request: Request): string {
  const secure = isSecureRequest(request) ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
}

/** Persistent login rate limit, counted in D1 per client IP. */
export async function assertLoginAllowed(env: Env, ip: string): Promise<void> {
  const since = Date.now() - LOGIN_WINDOW_MS;
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM login_attempts WHERE ip = ? AND created_at > ?"
  )
    .bind(ip, since)
    .first<{ count: number }>();
  if ((row?.count ?? 0) >= LOGIN_MAX_ATTEMPTS) {
    throw new ApiError(
      429,
      "Too many sign-in attempts. Wait 15 minutes and try again."
    );
  }
}

export async function recordLoginAttempt(
  env: Env,
  ip: string,
  success: boolean
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO login_attempts (id, ip, created_at) VALUES (?, ?, ?)"
  )
    .bind(randomToken(8), ip, Date.now())
    .run();
  if (success) {
    await env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?")
      .bind(ip)
      .run();
  }
}

export async function verifyPasscode(
  env: Env,
  candidate: string
): Promise<boolean> {
  if (!authConfigured(env)) return false;
  return safeEqual(candidate, env.APP_PASSCODE ?? "");
}
