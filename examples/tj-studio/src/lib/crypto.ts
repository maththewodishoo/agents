/** Cryptographic helpers. WebCrypto is available in Workers and Node 24. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function fromBase64Url(value: string): Uint8Array {
  const normalised = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalised + "=".repeat((4 - (normalised.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomToken(bytes = 24): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Constant-time comparison of two strings, via fixed-length digests. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b))
  ]);
  const left = new Uint8Array(digestA);
  const right = new Uint8Array(digestB);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

export async function hmacSign(
  secret: string,
  payload: string
): Promise<string> {
  const key = await hmacKey(secret);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payload)
  );
  return toBase64Url(new Uint8Array(signature));
}

export function decodeJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

export function encodeJson(value: unknown): string {
  return JSON.stringify(value);
}

export function decodeText(bytes: ArrayBuffer): string {
  return decoder.decode(new Uint8Array(bytes));
}

/** Derives the AES-GCM key used to encrypt provider credentials at rest. */
async function providerCryptoKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`tj-studio:provider-keys:${secret}`)
  );
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt"
  ]);
}

export async function encryptSecret(
  secret: string,
  plaintext: string
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await providerCryptoKey(secret);
  const buffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(plaintext)
  );
  return {
    ciphertext: toBase64Url(new Uint8Array(buffer)),
    iv: toBase64Url(iv)
  };
}

export async function decryptSecret(
  secret: string,
  ciphertext: string,
  iv: string
): Promise<string> {
  const key = await providerCryptoKey(secret);
  const buffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64Url(iv) as unknown as BufferSource },
    key,
    fromBase64Url(ciphertext) as unknown as BufferSource
  );
  return decodeText(buffer);
}

/** Last four characters only — enough to recognise a key, never enough to use it. */
export function keyHint(value: string): string {
  const trimmed = value.trim();
  return trimmed.length <= 4 ? "set" : `…${trimmed.slice(-4)}`;
}
