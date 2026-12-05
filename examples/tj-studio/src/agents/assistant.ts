import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import { callable } from "agents";
import { convertToModelMessages, streamText, tool } from "ai";
import { z } from "zod";
import { resolveChatModel } from "../lib/ai";
import { ensureSchema } from "../lib/db";
import { WORKERS_AI_MODELS } from "../lib/ai";

const DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

function allowedModel(model: string): boolean {
  if (WORKERS_AI_MODELS.some((entry) => entry.id === model)) return true;
  return /^(openai|openrouter|anthropic|google|custom):[\w./:-]+$/.test(model);
}

export class Assistant extends AIChatAgent<Env, { model: string }> {
  initialState = { model: "" };
  maxPersistedMessages = 200;

  @callable()
  async setModel(model: string): Promise<string> {
    if (typeof model !== "string" || !allowedModel(model)) {
      throw new Error("That model is not in the allowlist.");
    }
    this.setState({ ...this.state, model });
    return model;
  }

  @callable()
  async currentModel(): Promise<string> {
    return this.state.model || this.env.ASSISTANT_MODEL || DEFAULT_MODEL;
  }

  async onChatMessage(
    _onFinish: unknown,
    options?: OnChatMessageOptions
  ): Promise<Response> {
    await ensureSchema(this.env);
    const modelId = (
      this.state.model ||
      this.env.ASSISTANT_MODEL ||
      DEFAULT_MODEL
    ).trim();

    // Keep the D1 conversation index fresh for the conversation list/search.
    this.ctx.waitUntil(
      this.env.DB.prepare(
        "UPDATE conversations SET updated_at = ? WHERE id = ?"
      )
        .bind(Date.now(), this.name)
        .run()
        .catch(() => undefined)
    );

    const model = await resolveChatModel(this.env, modelId);

    const result = streamText({
      abortSignal: options?.abortSignal,
      model,
      system: [
        "You are TJ Autonomous AI Studio's assistant: a precise senior engineer and product partner.",
        "Be direct and practical. Use Markdown with fenced code blocks that include file paths.",
        "You can read the owner's studio data with the provided tools. Never invent projects, tasks, statistics or test results.",
        "If you need a capability the studio does not have (video generation, running Docker, browsing JS-heavy sites), say so plainly and describe the integration point.",
        "Today's date is " + new Date().toISOString().slice(0, 10) + "."
      ].join(" "),
      messages: await convertToModelMessages(this.messages),
      tools: {
        list_studio_projects: tool({
          description: "List projects stored in this studio with their status.",
          inputSchema: z.object({}),
          execute: async () => {
            const rows = await this.env.DB.prepare(
              "SELECT name, kind, status, updated_at FROM projects ORDER BY updated_at DESC LIMIT 20"
            ).all<{
              name: string;
              kind: string;
              status: string;
              updated_at: number;
            }>();
            return (rows.results ?? []).map((row) => ({
              name: row.name,
              kind: row.kind,
              status: row.status,
              updated: new Date(row.updated_at).toISOString()
            }));
          }
        }),
        search_memory: tool({
          description:
            "Search the owner's saved studio memory for decisions, notes and preferences.",
          inputSchema: z.object({
            query: z.string().describe("Words to search for")
          }),
          execute: async ({ query }) => {
            const like = `%${query.replace(/[%_]/g, "")}%`;
            const rows = await this.env.DB.prepare(
              "SELECT title, kind, content FROM memory WHERE title LIKE ?1 OR content LIKE ?1 ORDER BY pinned DESC, updated_at DESC LIMIT 8"
            )
              .bind(like)
              .all<{ title: string; kind: string; content: string }>();
            return rows.results ?? [];
          }
        }),
        studio_capabilities: tool({
          description:
            "Report which studio capabilities are truly available in this deployment.",
          inputSchema: z.object({}),
          execute: async () => ({
            workersAI: typeof this.env.AI?.run === "function",
            mediaStorage: Boolean(this.env.FILES),
            executionBackend: Boolean(this.env.EXEC_ENDPOINT),
            model: modelId
          })
        })
      }
    });

    return result.toUIMessageStreamResponse();
  }
}
