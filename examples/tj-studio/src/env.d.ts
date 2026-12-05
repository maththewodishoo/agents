/**
 * Worker bindings for TJ Autonomous AI Studio.
 *
 * Required secrets for a hosted deployment:
 *   wrangler secret put APP_PASSCODE     (you choose this; it unlocks the app)
 *   wrangler secret put SESSION_SECRET   (random 32+ chars; signs sessions)
 *
 * Optional vars/bindings:
 *   EXEC_ENDPOINT / EXEC_TOKEN — an OpenHands-compatible execution endpoint for
 *   the Testing agent and code runs. Without it the studio reports that no
 *   execution backend is configured instead of pretending to run code.
 */
interface Env {
  AI: Ai;
  DB: D1Database;
  FILES?: R2Bucket;
  Assistant: DurableObjectNamespace;
  StudioAgent: DurableObjectNamespace;
  ASSISTANT_MODEL: string;
  APP_PASSCODE?: string;
  SESSION_SECRET?: string;
  EXEC_ENDPOINT?: string;
  EXEC_TOKEN?: string;
}

declare module "*.css";
