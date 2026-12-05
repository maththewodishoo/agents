import type { LanguageModel } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createWorkersAI } from "workers-ai-provider";
import type { ModelView, ProviderView } from "../shared";
import { decryptSecret } from "./crypto";
import { sessionSecret } from "./auth";
import { ApiError } from "./http";

export type ProviderKind =
  | "workers-ai"
  | "openai-compatible"
  | "anthropic"
  | "google"
  | "search";

export interface ProviderDefinition {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  defaultModel: string;
  docs: string;
}

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: "workers-ai",
    name: "Cloudflare Workers AI",
    kind: "workers-ai",
    baseUrl: "",
    defaultModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    docs: "https://developers.cloudflare.com/workers-ai/models/"
  },
  {
    id: "openai",
    name: "OpenAI",
    kind: "openai-compatible",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1-mini",
    docs: "https://platform.openai.com/api-keys"
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    kind: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4.1-mini",
    docs: "https://openrouter.ai/keys"
  },
  {
    id: "anthropic",
    name: "Anthropic",
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com",
    defaultModel: "claude-sonnet-4-5",
    docs: "https://console.anthropic.com/settings/keys"
  },
  {
    id: "google",
    name: "Google Gemini",
    kind: "google",
    baseUrl: "https://generativelanguage.googleapis.com",
    defaultModel: "gemini-2.5-flash",
    docs: "https://aistudio.google.com/apikey"
  },
  {
    id: "custom",
    name: "OpenAI-compatible endpoint",
    kind: "openai-compatible",
    baseUrl: "",
    defaultModel: "",
    docs: ""
  },
  {
    id: "tavily",
    name: "Tavily Search",
    kind: "search",
    baseUrl: "https://api.tavily.com",
    defaultModel: "",
    docs: "https://app.tavily.com/home"
  },
  {
    id: "brave",
    name: "Brave Search",
    kind: "search",
    baseUrl: "https://api.search.brave.com",
    defaultModel: "",
    docs: "https://api-dashboard.search.brave.com/app/keys"
  }
];

export const WORKERS_AI_MODELS: ModelView[] = [
  {
    id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    label: "Llama 3.3 70B",
    provider: "workers-ai",
    vision: false,
    free: true
  },
  {
    id: "@cf/qwen/qwen2.5-coder-32b-instruct",
    label: "Qwen 2.5 Coder 32B",
    provider: "workers-ai",
    vision: false,
    free: true
  },
  {
    id: "@cf/meta/llama-3.2-11b-vision-instruct",
    label: "Llama 3.2 11B Vision",
    provider: "workers-ai",
    vision: true,
    free: true
  },
  {
    id: "@cf/deepseek-ai/deepseek-v4.1-flash-1017",
    label: "DeepSeek Flash",
    provider: "workers-ai",
    vision: false,
    free: true
  }
];

export function providerById(providerId: string): ProviderDefinition | null {
  return PROVIDERS.find((provider) => provider.id === providerId) ?? null;
}

export function workersAiAvailable(env: Env): boolean {
  return typeof env.AI?.run === "function";
}

export interface StoredProvider {
  provider: string;
  ciphertext: string;
  iv: string;
  hint: string;
  base_url: string;
  model: string;
}

export async function storedProviders(env: Env): Promise<StoredProvider[]> {
  const result = await env.DB.prepare(
    "SELECT provider, ciphertext, iv, hint, base_url, model FROM provider_keys"
  ).all<StoredProvider>();
  return result.results ?? [];
}

export async function getProviderSecret(
  env: Env,
  providerId: string
): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT ciphertext, iv FROM provider_keys WHERE provider = ?"
  )
    .bind(providerId)
    .first<{ ciphertext: string; iv: string }>();
  if (!row) return null;
  try {
    return await decryptSecret(sessionSecret(env), row.ciphertext, row.iv);
  } catch {
    return null;
  }
}

export async function providerStatuses(env: Env): Promise<ProviderView[]> {
  const stored = await storedProviders(env);
  const byId = new Map(stored.map((row) => [row.provider, row]));
  return PROVIDERS.map((definition) => {
    if (definition.kind === "workers-ai") {
      const available = workersAiAvailable(env);
      return {
        id: definition.id,
        name: definition.name,
        kind: definition.kind,
        configured: available,
        hint: "binding",
        baseUrl: "",
        model: definition.defaultModel,
        status: available ? "ready" : "not_configured",
        detail: available
          ? "Binding present. On a deployed Worker this uses your account's free Workers AI allowance; local dev without credentials fails per request with a clear error."
          : "The AI binding is not available in this runtime."
      } satisfies ProviderView;
    }
    const row = byId.get(definition.id);
    const needsBaseUrl = definition.id === "custom";
    const configured =
      Boolean(row) && (!needsBaseUrl || Boolean(row?.base_url));
    return {
      id: definition.id,
      name: definition.name,
      kind: definition.kind,
      configured,
      hint: row?.hint ?? "",
      baseUrl: row?.base_url || definition.baseUrl,
      model: row?.model || definition.defaultModel,
      status: configured ? "ready" : "not_configured",
      detail: configured
        ? "Key stored server-side and encrypted at rest."
        : needsBaseUrl
          ? "Add a base URL and key to use another OpenAI-compatible API."
          : "No key configured."
    } satisfies ProviderView;
  });
}

export async function availableModels(env: Env): Promise<ModelView[]> {
  const models: ModelView[] = workersAiAvailable(env) ? WORKERS_AI_MODELS : [];
  const stored = await storedProviders(env);
  for (const row of stored) {
    const definition = providerById(row.provider);
    if (!definition || definition.kind === "search" || !row.model) continue;
    if (
      definition.kind === "openai-compatible" &&
      !row.base_url &&
      definition.id === "custom"
    ) {
      continue;
    }
    models.push({
      id: `${definition.id}:${row.model}`,
      label: `${definition.name} · ${row.model}`,
      provider: definition.id,
      vision: false,
      free: false
    });
  }
  return models;
}

function extractText(result: unknown): string {
  if (typeof result === "string") return result;
  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;
    if (typeof record.response === "string") return record.response;
    if (typeof record.text === "string") return record.text;
    if (Array.isArray(record.choices)) {
      const first = record.choices[0];
      if (first && typeof first === "object") {
        const message = (first as Record<string, unknown>).message;
        if (message && typeof message === "object") {
          const content = (message as Record<string, unknown>).content;
          if (typeof content === "string") return content;
        }
        const text = (first as Record<string, unknown>).text;
        if (typeof text === "string") return text;
      }
    }
    if (Array.isArray(record.content)) {
      const parts = record.content
        .map((part) =>
          part && typeof part === "object" && "text" in part
            ? String((part as Record<string, unknown>).text)
            : ""
        )
        .join("");
      if (parts) return parts;
    }
  }
  throw new ApiError(502, "The model returned an unexpected response shape.");
}

export interface CompletionInput {
  model: string;
  system: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}

const REQUEST_TIMEOUT_MS = 90_000;

/** Non-streaming completion used by agents, research, builder and evals. */
export async function complete(
  env: Env,
  input: CompletionInput
): Promise<string> {
  const signal = input.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const providerId = input.model.includes(":")
    ? input.model.slice(0, input.model.indexOf(":"))
    : "workers-ai";
  const modelName = input.model.includes(":")
    ? input.model.slice(input.model.indexOf(":") + 1)
    : input.model;

  if (providerId === "workers-ai") {
    if (!workersAiAvailable(env)) {
      throw new ApiError(
        503,
        "Workers AI is unavailable. Deploy the Worker (or run `wrangler dev --remote`) to use the free AI binding."
      );
    }
    try {
      const result = await env.AI.run(
        modelName as never,
        {
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.prompt }
          ],
          max_tokens: input.maxTokens ?? 1400,
          temperature: input.temperature ?? 0.4
        } as never
      );
      return extractText(result).trim();
    } catch (error) {
      throw new ApiError(
        502,
        `Workers AI request failed for ${modelName}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  const definition = providerById(providerId);
  if (!definition) {
    throw new ApiError(400, `Unknown model provider "${providerId}".`);
  }
  const apiKey = await getProviderSecret(env, providerId);
  if (!apiKey) {
    throw new ApiError(
      400,
      `${definition.name} is not configured. Add its API key in Settings → Providers.`
    );
  }
  const stored = await env.DB.prepare(
    "SELECT base_url, model FROM provider_keys WHERE provider = ?"
  )
    .bind(providerId)
    .first<{ base_url: string; model: string }>();
  const baseUrl = (stored?.base_url || definition.baseUrl).replace(/\/$/, "");
  if (!baseUrl) {
    throw new ApiError(400, `${definition.name} needs a base URL.`);
  }

  try {
    if (definition.kind === "anthropic") {
      const response = await fetch(`${baseUrl}/v1/messages`, {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: modelName,
          max_tokens: input.maxTokens ?? 1400,
          temperature: input.temperature ?? 0.4,
          system: input.system,
          messages: [{ role: "user", content: input.prompt }]
        })
      });
      if (!response.ok)
        throw await providerHttpError(definition.name, response);
      return extractText(await response.json()).trim();
    }

    if (definition.kind === "google") {
      const response = await fetch(
        `${baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: input.system }] },
            contents: [{ role: "user", parts: [{ text: input.prompt }] }],
            generationConfig: {
              maxOutputTokens: input.maxTokens ?? 1400,
              temperature: input.temperature ?? 0.4
            }
          })
        }
      );
      if (!response.ok)
        throw await providerHttpError(definition.name, response);
      const data = (await response.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("");
      if (!text)
        throw new ApiError(502, `${definition.name} returned no text.`);
      return text.trim();
    }

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: modelName,
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.prompt }
        ],
        max_tokens: input.maxTokens ?? 1400,
        temperature: input.temperature ?? 0.4
      })
    });
    if (!response.ok) throw await providerHttpError(definition.name, response);
    return extractText(await response.json()).trim();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      502,
      `${definition.name} request failed: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

async function providerHttpError(
  providerName: string,
  response: Response
): Promise<ApiError> {
  const body = (await response.text()).slice(0, 300);
  return new ApiError(
    response.status === 401 || response.status === 403 ? 400 : 502,
    `${providerName} returned ${response.status}: ${body || "no details"}`
  );
}

/**
 * Wraps a Workers AI model so consecutive duplicate text deltas are dropped.
 * Workers AI sometimes returns the same chunk in both its native `response`
 * field and the OpenAI-shaped `choices` field, which would otherwise be
 * streamed twice.
 */
function dedupWorkersAiModel(model: LanguageModel): LanguageModel {
  const base = model as unknown as {
    doStream?: (options: unknown) => Promise<{ stream: ReadableStream<unknown>; [key: string]: unknown }>;
    [key: string]: unknown;
  };
  if (typeof base.doStream !== "function") return model;
  const original = base.doStream.bind(base);
  const wrapped = Object.create(base);
  wrapped.doStream = async (options: unknown) => {
    const result = (await original(options)) as {
      stream: ReadableStream<unknown>;
      [key: string]: unknown;
    };
    const reader = result.stream.getReader();
    let lastDelta: string | undefined;
    let seenText = false;
    const stream = new ReadableStream({
      async pull(controller) {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            controller.close();
            return;
          }
          const part = value as { type?: string; delta?: unknown } | null;
          if (part && part.type === "text-delta" && typeof part.delta === "string") {
            if (seenText && part.delta === lastDelta) {
              // Drop the duplicate delta.
              continue;
            }
            lastDelta = part.delta;
            seenText = true;
          } else {
            // Reset tracking when a different part arrives.
            lastDelta = undefined;
            seenText = false;
          }
          controller.enqueue(value);
          return;
        }
      },
      cancel(reason) {
        void reader.cancel(reason);
      }
    });
    return { ...result, stream };
  };
  return wrapped as unknown as LanguageModel;
}

/**
 * Resolves an AI SDK model for the streaming assistant. Workers AI models are
 * free-tier; configured providers use their stored key server-side only.
 */
export async function resolveChatModel(
  env: Env,
  modelId: string
): Promise<LanguageModel> {
  if (!modelId || modelId.startsWith("@cf/")) {
    if (!workersAiAvailable(env)) {
      throw new ApiError(
        503,
        "Workers AI is not available in this runtime, so the assistant cannot stream. Deploy the Worker or run wrangler dev --remote, then reload."
      );
    }
    const workersai = createWorkersAI({ binding: env.AI });
    const base = workersai(
      modelId ||
        env.ASSISTANT_MODEL ||
        "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
    );
    // Workers AI can emit the same delta twice (once in its native
    // `response` field and once in the OpenAI-shaped `choices` field).
    // Collapse consecutive identical text deltas so the assistant never
    // shows duplicated words.
    return dedupWorkersAiModel(base);
  }

  const providerId = modelId.slice(0, modelId.indexOf(":"));
  const modelName = modelId.slice(modelId.indexOf(":") + 1);
  const definition = providerById(providerId);
  if (!definition) {
    throw new ApiError(400, `Unknown assistant provider "${providerId}".`);
  }
  const apiKey = await getProviderSecret(env, providerId);
  if (!apiKey) {
    throw new ApiError(
      400,
      `${definition.name} has no key. Add one in Settings → Providers, or pick a Workers AI model.`
    );
  }
  const row = await env.DB.prepare(
    "SELECT base_url FROM provider_keys WHERE provider = ?"
  )
    .bind(providerId)
    .first<{ base_url: string }>();
  const baseUrl = (row?.base_url || definition.baseUrl).replace(/\/$/, "");

  if (definition.kind === "anthropic") {
    return createAnthropic({ apiKey })(modelName);
  }
  if (definition.kind === "google") {
    return createGoogleGenerativeAI({ apiKey })(modelName);
  }
  if (definition.kind === "openai-compatible") {
    return createOpenAI({ apiKey, baseURL: baseUrl })(modelName);
  }
  throw new ApiError(400, `${definition.name} cannot be used for chat.`);
}
