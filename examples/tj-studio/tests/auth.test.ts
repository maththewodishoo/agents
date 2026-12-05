import { describe, expect, it } from "vitest";
import {
  clearedSessionCookie,
  createSessionToken,
  isAuthenticated,
  sessionCookie,
  verifySessionToken
} from "../src/lib/auth";
import {
  decryptSecret,
  encryptSecret,
  hmacSign,
  safeEqual
} from "../src/lib/crypto";
import { isSameOrigin } from "../src/lib/http";

const env = {
  APP_PASSCODE: "correct horse battery staple",
  SESSION_SECRET: "a".repeat(48)
} as Env;

function requestWith(cookie?: string): Request {
  return new Request("https://studio.example/api/bootstrap", {
    headers: cookie ? { cookie } : {}
  });
}

describe("session security", () => {
  it("signs and verifies its own sessions", async () => {
    const token = await createSessionToken(env);
    const payload = await verifySessionToken(env, token);
    expect(payload?.sub).toBe("owner");
    expect(payload?.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it("rejects tampered or unsigned tokens", async () => {
    const token = await createSessionToken(env);
    const [body] = token.split(".");
    expect(await verifySessionToken(env, `${body}.forged`)).toBeNull();
    expect(await verifySessionToken(env, token)).not.toBeNull();

    const otherEnv = { ...env, SESSION_SECRET: "b".repeat(48) } as Env;
    expect(await verifySessionToken(otherEnv, token)).toBeNull();
  });

  it("authenticates through the session cookie only", async () => {
    const token = await createSessionToken(env);
    expect(await isAuthenticated(requestWith(`tj_session=${token}`), env)).toBe(
      true
    );
    expect(await isAuthenticated(requestWith("tj_session=nope"), env)).toBe(
      false
    );
    expect(await isAuthenticated(requestWith(), env)).toBe(false);
  });

  it("sets hardened cookie attributes", () => {
    const cookie = sessionCookie(
      new Request("https://studio.example/"),
      "token"
    );
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Secure");
    expect(clearedSessionCookie(new Request("http://localhost/"))).toContain(
      "Max-Age=0"
    );
  });

  it("rejects cross-site mutations", () => {
    const same = new Request("https://studio.example/api/memory", {
      method: "POST",
      headers: { origin: "https://studio.example" }
    });
    const cross = new Request("https://studio.example/api/memory", {
      method: "POST",
      headers: { origin: "https://evil.example" }
    });
    expect(isSameOrigin(same)).toBe(true);
    expect(isSameOrigin(cross)).toBe(false);
    expect(isSameOrigin(new Request("https://studio.example/api/memory"))).toBe(
      true
    );

    // Proxied request: the URL host differs but the browser's Host matches.
    const proxied = new Request("http://internal:3000/api/memory", {
      method: "POST",
      headers: { origin: "https://studio.example", host: "studio.example" }
    });
    expect(isSameOrigin(proxied)).toBe(true);
    const proxiedCross = new Request("http://internal:3000/api/memory", {
      method: "POST",
      headers: { origin: "https://evil.example", host: "studio.example" }
    });
    expect(isSameOrigin(proxiedCross)).toBe(false);
  });
});

describe("provider key encryption", () => {
  it("round-trips a secret", async () => {
    const secret = "a".repeat(48);
    const encrypted = await encryptSecret(secret, "sk-live-123456");
    expect(encrypted.ciphertext).not.toContain("sk-live");
    expect(
      await decryptSecret(secret, encrypted.ciphertext, encrypted.iv)
    ).toBe("sk-live-123456");
  });

  it("fails to decrypt with another key", async () => {
    const encrypted = await encryptSecret("a".repeat(48), "sk-live-123456");
    await expect(
      decryptSecret("b".repeat(48), encrypted.ciphertext, encrypted.iv)
    ).rejects.toBeTruthy();
  });

  it("compares secrets in constant time helpers", async () => {
    expect(await safeEqual("abc", "abc")).toBe(true);
    expect(await safeEqual("abc", "abd")).toBe(false);
    expect(await safeEqual("", "")).toBe(true);
    expect(await hmacSign("k", "payload")).toBe(await hmacSign("k", "payload"));
    expect(await hmacSign("k", "payload")).not.toBe(
      await hmacSign("k", "other")
    );
  });
});
