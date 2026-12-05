import type { MediaView } from "../shared";
import { id, logActivity, now } from "./db";
import { ApiError } from "./http";

export const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
export const SPEECH_MODEL = "@cf/myshell-ai/melotts";
export const TRANSCRIBE_MODEL = "@cf/openai/whisper";

export const IMAGE_MODEL_ALT = "@cf/stabilityai/stable-diffusion-xl-base-1.0";

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function aiAvailable(env: Env): void {
  if (typeof env.AI?.run !== "function") {
    throw new ApiError(
      503,
      "Workers AI is unavailable in this runtime. Generated media needs the AI binding (deployed Worker or wrangler dev --remote)."
    );
  }
}

export async function saveMedia(
  env: Env,
  input: {
    kind: "image" | "audio" | "video" | "file";
    prompt: string;
    model: string;
    mime: string;
    bytes: Uint8Array;
    meta?: Record<string, unknown>;
  }
): Promise<MediaView> {
  const mediaId = id();
  const createdAt = now();
  let r2Key: string | null = null;
  let inlineData: string | null = null;

  if (env.FILES) {
    r2Key = `media/${mediaId}`;
    await env.FILES.put(r2Key, input.bytes, {
      httpMetadata: { contentType: input.mime }
    });
  } else if (input.bytes.byteLength <= 1_500_000) {
    inlineData = bytesToBase64(input.bytes);
  } else {
    throw new ApiError(
      507,
      "This file is too large to return inline. Bind an R2 bucket named FILES to store media."
    );
  }

  await env.DB.prepare(
    "INSERT INTO media (id, kind, prompt, model, mime, r2_key, inline_data, bytes, created_at, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(
      mediaId,
      input.kind,
      input.prompt.slice(0, 1000),
      input.model,
      input.mime,
      r2Key,
      inlineData,
      input.bytes.byteLength,
      createdAt,
      JSON.stringify(input.meta ?? {})
    )
    .run();

  return {
    id: mediaId,
    kind: input.kind,
    prompt: input.prompt,
    model: input.model,
    mime: input.mime,
    bytes: input.bytes.byteLength,
    createdAt,
    url: `/api/media/${mediaId}/raw`,
    meta: input.meta ?? {}
  };
}

export async function generateImage(
  env: Env,
  input: { prompt: string; steps?: number }
): Promise<MediaView> {
  aiAvailable(env);
  const prompt = input.prompt.trim();
  if (prompt.length < 3)
    throw new ApiError(400, "Describe the image to create.");

  let lastError = "";
  for (const model of [IMAGE_MODEL, IMAGE_MODEL_ALT]) {
    try {
      const result = (await env.AI.run(
        model as never,
        {
          prompt,
          steps: Math.min(Math.max(input.steps ?? 4, 1), 8)
        } as never
      )) as { image?: string };
      if (result?.image) {
        const bytes = base64ToBytes(result.image);
        const media = await saveMedia(env, {
          kind: "image",
          prompt,
          model,
          mime: "image/jpeg",
          bytes,
          meta: { source: "text-to-image" }
        });
        await logActivity(env, {
          kind: "media",
          title: "Generated an image",
          detail: prompt.slice(0, 120),
          status: "success"
        });
        return media;
      }
      lastError = `${model} returned no image data.`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  throw new ApiError(502, `Image generation failed: ${lastError}`);
}

export async function generateSpeech(
  env: Env,
  input: { text: string; lang?: string }
): Promise<MediaView> {
  aiAvailable(env);
  const text = input.text.trim();
  if (!text) throw new ApiError(400, "Text is required for speech.");
  if (text.length > 2000) {
    throw new ApiError(400, "Speak at most 2000 characters at a time.");
  }
  try {
    const result = (await env.AI.run(
      SPEECH_MODEL as never,
      {
        prompt: text,
        lang: input.lang || "en"
      } as never
    )) as { audio?: string } | ArrayBuffer;
    let bytes: Uint8Array;
    if (result instanceof ArrayBuffer) {
      bytes = new Uint8Array(result);
    } else if (result && typeof result === "object" && result.audio) {
      bytes = base64ToBytes(result.audio);
    } else {
      throw new ApiError(502, "The speech model returned no audio.");
    }
    return saveMedia(env, {
      kind: "audio",
      prompt: text.slice(0, 400),
      model: SPEECH_MODEL,
      mime: "audio/mpeg",
      bytes,
      meta: { lang: input.lang || "en", source: "text-to-speech" }
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      502,
      `Speech generation failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export async function transcribeAudio(
  env: Env,
  audio: ArrayBuffer
): Promise<MediaView & { transcript: string }> {
  aiAvailable(env);
  if (audio.byteLength === 0) throw new ApiError(400, "Audio file is empty.");
  if (audio.byteLength > 20_000_000) {
    throw new ApiError(413, "Audio files must be smaller than 20 MB.");
  }
  try {
    const result = (await env.AI.run(
      TRANSCRIBE_MODEL as never,
      {
        audio: [...new Uint8Array(audio)]
      } as never
    )) as { text?: string };
    const transcript = (result?.text ?? "").trim();
    if (!transcript) throw new ApiError(502, "No speech was recognised.");
    const media = await saveMedia(env, {
      kind: "audio",
      prompt: transcript.slice(0, 400),
      model: TRANSCRIBE_MODEL,
      mime: "audio/webm",
      bytes: new Uint8Array(audio),
      meta: { source: "speech-to-text", transcript }
    });
    return { ...media, transcript };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      502,
      `Transcription failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export async function readMedia(env: Env, mediaId: string): Promise<Response> {
  const row = await env.DB.prepare(
    "SELECT mime, r2_key, inline_data FROM media WHERE id = ?"
  )
    .bind(mediaId)
    .first<{
      mime: string;
      r2_key: string | null;
      inline_data: string | null;
    }>();
  if (!row) return new Response("Not found", { status: 404 });

  const headers = new Headers({
    "content-type": row.mime,
    "cache-control": "private, max-age=3600",
    "content-security-policy": "default-src 'none'; sandbox"
  });

  if (row.r2_key && env.FILES) {
    const object = await env.FILES.get(row.r2_key);
    if (!object) return new Response("Not found", { status: 404 });
    return new Response(object.body, { headers });
  }
  if (row.inline_data) {
    const bytes = base64ToBytes(row.inline_data);
    return new Response(bytes.buffer as ArrayBuffer, { headers });
  }
  return new Response("Not found", { status: 404 });
}
