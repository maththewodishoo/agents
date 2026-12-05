export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function json(body: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { ...init, headers });
}

export function fail(status: number, message: string): Response {
  return json({ error: message }, { status });
}

export function methodNotAllowed(allow: string): Response {
  return new Response("Method not allowed", {
    status: 405,
    headers: { allow }
  });
}

const MAX_BODY_BYTES = 2_000_000;

export async function readJson<T>(request: Request): Promise<T> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/json")) {
    throw new ApiError(415, "Expected an application/json request body.");
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new ApiError(413, "Request body is too large.");
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(400, "Request body is not valid JSON.");
  }
}

/**
 * Rejects cross-site state changes (cookie sessions need this). The Host header
 * is compared as well as the URL host because development proxies and custom
 * domains can rewrite the URL while the browser still sends the real Host.
 * Browsers cannot forge Host, so this remains a valid CSRF check.
 */
export function isSameOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;

  // Preferred signal: browsers set this and pages cannot forge it. It also
  // survives development proxies that rewrite the URL and Host header.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "same-origin" || fetchSite === "none";

  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser clients; auth still applies
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const hosts = new Set<string>();
    try {
      hosts.add(new URL(request.url).host.toLowerCase());
    } catch {
      // ignore malformed request URLs
    }
    const hostHeader = request.headers.get("host");
    if (hostHeader) hosts.add(hostHeader.toLowerCase());
    return hosts.has(originHost);
  } catch {
    return false;
  }
}

export function requireString(
  value: unknown,
  field: string,
  maxLength = 20_000
): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ApiError(400, `${field} is required.`);
  }
  if (value.length > maxLength) {
    throw new ApiError(400, `${field} is too long.`);
  }
  return value.trim();
}

export function optionalString(
  value: unknown,
  field: string,
  maxLength = 20_000
): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new ApiError(400, `${field} must be a string.`);
  }
  if (value.length > maxLength) {
    throw new ApiError(400, `${field} is too long.`);
  }
  return value;
}

export async function withErrors(
  handler: () => Promise<Response>
): Promise<Response> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof ApiError) return fail(error.status, error.message);
    const message = error instanceof Error ? error.message : "Unexpected error";
    console.error("unhandled API error", error);
    return fail(500, message);
  }
}
