/**
 * Types shared by the Worker and the browser client. Runtime-free so both
 * bundles can import it.
 */

export type AgentId =
  | "chief"
  | "engineer"
  | "debugger"
  | "researcher"
  | "browser"
  | "github"
  | "uiux"
  | "testing"
  | "automation"
  | "media";

export type TaskStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export type TaskLogLevel = "info" | "success" | "warn" | "error";

export interface TaskLog {
  id: string;
  ts: number;
  level: TaskLogLevel;
  message: string;
}

export interface TaskStep {
  label: string;
  status: "pending" | "active" | "done" | "failed" | "skipped";
}

export interface ApprovalRequest {
  action: string;
  summary: string;
}

export interface AgentTask {
  id: string;
  agent: AgentId;
  title: string;
  instruction: string;
  status: TaskStatus;
  progress: number;
  createdAt: number;
  updatedAt: number;
  logs: TaskLog[];
  steps: TaskStep[];
  result: string;
  error: string;
  projectId: string | null;
  parentId: string | null;
  approval: ApprovalRequest | null;
}

export interface StudioState {
  tasks: AgentTask[];
  model: string;
  lastAutomationCheck: number;
}

export interface AgentDefinitionView {
  id: AgentId;
  name: string;
  role: string;
  responsibilities: string[];
  capabilities: string[];
  needsApproval: string[];
  available: boolean;
}

export interface ProviderView {
  id: string;
  name: string;
  kind: "workers-ai" | "openai-compatible" | "anthropic" | "google" | "search";
  configured: boolean;
  hint: string;
  baseUrl: string;
  model: string;
  status: "ready" | "not_configured" | "error";
  detail: string;
}

export interface ModelView {
  id: string;
  label: string;
  provider: string;
  vision: boolean;
  free: boolean;
}

export interface ProjectView {
  id: string;
  name: string;
  description: string;
  kind: string;
  status: string;
  plan: string;
  previewHtml: string | null;
  repo: string | null;
  model: string | null;
  createdAt: number;
  updatedAt: number;
  files: { path: string; content: string; updatedAt: number }[];
}

export interface MemoryView {
  id: string;
  scope: string;
  kind: string;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ActivityView {
  id: string;
  kind: string;
  title: string;
  detail: string;
  status: string;
  createdAt: number;
}

export interface MediaView {
  id: string;
  kind: "image" | "audio" | "video" | "file";
  prompt: string;
  model: string;
  mime: string;
  bytes: number;
  createdAt: number;
  url: string;
  meta: Record<string, unknown>;
}

export interface ResearchSource {
  title: string;
  url: string;
  excerpt: string;
}

export interface ResearchView {
  id: string;
  question: string;
  summary: string;
  sources: ResearchSource[];
  model: string;
  createdAt: number;
}

export interface GitHubStatus {
  configured: boolean;
  login: string;
  scopes: string;
  error: string;
}

export interface GitHubRepo {
  fullName: string;
  private: boolean;
  defaultBranch: string;
  updatedAt: string;
  description: string | null;
}

export interface GitHubEntry {
  name: string;
  path: string;
  type: "file" | "dir" | "other";
  size: number;
}

export interface GitHubFile {
  path: string;
  sha: string;
  content: string;
  truncated: boolean;
}

export interface HarnessPrompt {
  id: string;
  name: string;
  body: string;
  version: number;
  notes: string;
  createdAt: number;
  runs: number;
  lastScore: number | null;
}

export interface HarnessRun {
  id: string;
  promptVersionId: string;
  model: string;
  cases: number;
  passed: number;
  createdAt: number;
  results: {
    input: string;
    expected: string;
    output: string;
    pass: boolean;
    notes: string;
  }[];
}

export interface AutomationView {
  id: string;
  name: string;
  instruction: string;
  agent: AgentId;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: number | null;
  createdAt: number;
}

export interface CapabilityView {
  id: string;
  label: string;
  available: boolean;
  detail: string;
}

export interface Bootstrap {
  stats: {
    models: number;
    projects: number;
    agents: number;
    completedTasks: number;
  };
  agents: AgentDefinitionView[];
  models: ModelView[];
  projects: ProjectView[];
  activity: ActivityView[];
  providers: ProviderView[];
  capabilities: CapabilityView[];
  memoryCount: number;
  conversations: {
    id: string;
    title: string;
    model: string;
    updatedAt: number;
  }[];
  assistantModel: string;
}
