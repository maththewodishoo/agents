import { Agent, callable } from "agents";
import type {
  AgentId,
  AgentTask,
  StudioState,
  TaskLogLevel,
  TaskStatus
} from "../shared";
import { isAgentId, stepsFor } from "../lib/agents/plan";
import { agentDefinition } from "../lib/agents/definitions";
import {
  executeAgentTask,
  TaskCancelledError,
  type RunnerHooks,
  type RunOutcome
} from "../lib/agents/runner";
import { ensureSchema, logActivity, now } from "../lib/db";

const MAX_TASKS = 40;
const MAX_LOGS = 100;
const DEFAULT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

export interface CreateTaskInput {
  agent: string;
  title?: string;
  instruction: string;
  projectId?: string;
}

function emptySteps(agent: AgentId): AgentTask["steps"] {
  return stepsFor(agent).map((label, index) => ({
    label,
    status: index === 0 ? "active" : "pending"
  }));
}

export class StudioAgent extends Agent<Env, StudioState> {
  initialState: StudioState = {
    tasks: [],
    model: DEFAULT_MODEL,
    lastAutomationCheck: 0
  };

  private controllers = new Map<string, AbortController>();
  private started = false;

  async onStart(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await ensureSchema(this.env);
    try {
      await this.scheduleEvery(300, "checkAutomations");
    } catch (error) {
      console.warn("automation schedule unavailable", error);
    }
  }

  @callable()
  async createTask(input: CreateTaskInput): Promise<AgentTask> {
    await ensureSchema(this.env);
    const instruction =
      typeof input.instruction === "string" ? input.instruction.trim() : "";
    if (!instruction || instruction.length > 8000) {
      throw new Error("Give the agent an instruction (up to 8000 characters).");
    }
    if (!isAgentId(input.agent)) throw new Error("Unknown agent.");
    const title = (input.title?.trim() || instruction).slice(0, 120);
    const task: AgentTask = {
      id: crypto.randomUUID(),
      agent: input.agent,
      title,
      instruction,
      status: "queued",
      progress: 0,
      createdAt: now(),
      updatedAt: now(),
      logs: [],
      steps: emptySteps(input.agent),
      result: "",
      error: "",
      projectId: input.projectId?.trim() || null,
      parentId: null,
      approval: null
    };
    this.pushTask(task);
    await this.recordStart(task);
    await logActivity(this.env, {
      kind: "agent",
      title: `${agentDefinition(task.agent).name} queued: ${task.title}`,
      detail: instruction.slice(0, 200),
      status: "pending"
    });
    this.ctx.waitUntil(
      this.runTask(task.id, false).catch((error) =>
        console.error("task run failed", error)
      )
    );
    return task;
  }

  @callable()
  async approveTask(taskId: string): Promise<void> {
    const task = this.findTask(taskId);
    if (!task || task.status !== "waiting_approval") return;
    this.patchTask(taskId, {
      status: "running",
      approval: null,
      logs: this.appendLog(task.logs, "info", "Approved by the owner")
    });
    this.ctx.waitUntil(
      this.runTask(taskId, true).catch((error) =>
        console.error("approved task run failed", error)
      )
    );
  }

  @callable()
  async rejectTask(taskId: string): Promise<void> {
    const task = this.findTask(taskId);
    if (!task) return;
    this.controllers.get(taskId)?.abort();
    this.patchTask(taskId, {
      status: "cancelled",
      approval: null,
      logs: this.appendLog(task.logs, "warn", "Rejected by the owner"),
      updatedAt: now()
    });
    await this.finishRecord(taskId, "cancelled", "", "Rejected by the owner");
  }

  @callable()
  async cancelTask(taskId: string): Promise<void> {
    const task = this.findTask(taskId);
    if (!task) return;
    this.controllers.get(taskId)?.abort();
    this.patchTask(taskId, {
      status: "cancelled",
      approval: null,
      logs: this.appendLog(task.logs, "warn", "Cancelled by the owner"),
      updatedAt: now()
    });
    await this.finishRecord(taskId, "cancelled", task.result, "Cancelled");
  }

  @callable()
  async retryTask(taskId: string): Promise<void> {
    const task = this.findTask(taskId);
    if (!task) return;
    this.patchTask(taskId, {
      status: "queued",
      progress: 0,
      result: "",
      error: "",
      approval: null,
      steps: emptySteps(task.agent),
      logs: this.appendLog([], "info", "Retrying task"),
      updatedAt: now()
    });
    await this.recordStart(task);
    this.ctx.waitUntil(
      this.runTask(taskId, false).catch((error) =>
        console.error("retry failed", error)
      )
    );
  }

  @callable()
  async deleteTask(taskId: string): Promise<void> {
    this.controllers.get(taskId)?.abort();
    this.setState({
      ...this.state,
      tasks: this.state.tasks.filter((task) => task.id !== taskId)
    });
  }

  @callable()
  async clearFinished(): Promise<void> {
    const active: TaskStatus[] = ["queued", "running", "waiting_approval"];
    this.setState({
      ...this.state,
      tasks: this.state.tasks.filter((task) => active.includes(task.status))
    });
  }

  @callable()
  async setModel(model: string): Promise<string> {
    if (
      typeof model !== "string" ||
      !(
        model.startsWith("@cf/") ||
        /^(openai|openrouter|anthropic|google|custom):[\w./:-]+$/.test(model)
      )
    ) {
      throw new Error("Unsupported model.");
    }
    this.setState({ ...this.state, model });
    return model;
  }

  @callable()
  async checkAutomations(): Promise<number> {
    await ensureSchema(this.env);
    const current = now();
    const due = await this.env.DB.prepare(
      "SELECT id, name, instruction, agent, interval_minutes, last_run_at FROM automations WHERE enabled = 1"
    ).all<{
      id: string;
      name: string;
      instruction: string;
      agent: string;
      interval_minutes: number;
      last_run_at: number | null;
    }>();

    let started = 0;
    for (const automation of due.results ?? []) {
      const last = automation.last_run_at ?? 0;
      if (current - last < automation.interval_minutes * 60_000) continue;
      if (!isAgentId(automation.agent)) continue;
      const duplicate = this.state.tasks.some(
        (task) =>
          task.instruction === automation.instruction &&
          (task.status === "running" || task.status === "queued")
      );
      await this.env.DB.prepare(
        "UPDATE automations SET last_run_at = ? WHERE id = ?"
      )
        .bind(current, automation.id)
        .run();
      if (duplicate) continue;

      const task: AgentTask = {
        id: crypto.randomUUID(),
        agent: automation.agent,
        title: `Scheduled: ${automation.name}`.slice(0, 120),
        instruction: automation.instruction,
        status: "queued",
        progress: 0,
        createdAt: current,
        updatedAt: current,
        logs: [],
        steps: emptySteps(automation.agent),
        result: "",
        error: "",
        projectId: null,
        parentId: null,
        approval: null
      };
      this.pushTask(task);
      await this.recordStart(task);
      started += 1;
      this.ctx.waitUntil(
        this.runTask(task.id, false).catch((error) =>
          console.error("scheduled task failed", error)
        )
      );
    }
    this.setState({ ...this.state, lastAutomationCheck: current });
    return started;
  }

  /** Runs a specialist task on behalf of the Chief agent and returns its result. */
  private async runChild(
    agent: AgentId,
    title: string,
    instruction: string,
    parentId: string,
    approved: boolean
  ): Promise<string> {
    const child: AgentTask = {
      id: crypto.randomUUID(),
      agent,
      title: title.slice(0, 120),
      instruction,
      status: "running",
      progress: 0,
      createdAt: now(),
      updatedAt: now(),
      logs: [],
      steps: emptySteps(agent),
      result: "",
      error: "",
      projectId: this.findTask(parentId)?.projectId ?? null,
      parentId,
      approval: null
    };
    this.pushTask(child);
    const outcome = await this.execute(child, approved);
    return outcome.status === "completed"
      ? outcome.result
      : `${outcome.error || outcome.result || "No result returned."}`;
  }

  private async runTask(taskId: string, approved: boolean): Promise<void> {
    const task = this.findTask(taskId);
    if (!task || task.status === "cancelled") return;
    this.patchTask(taskId, {
      status: "running",
      approval: null,
      steps: emptySteps(task.agent),
      logs: this.appendLog(task.logs, "info", "Task started")
    });
    const existing = this.findTask(taskId);
    if (!existing) return;
    const outcome = await this.execute(existing, approved);

    if (outcome.status === "waiting_approval") {
      this.patchTask(taskId, {
        status: "waiting_approval",
        approval: outcome.approval ?? null,
        logs: this.appendLog(
          this.findTask(taskId)?.logs ?? [],
          "warn",
          `Approval needed: ${outcome.approval?.summary ?? "sensitive action"}`
        ),
        updatedAt: now()
      });
      await this.finishRecord(taskId, "waiting_approval", "", "");
      return;
    }

    if (outcome.status === "completed") {
      this.patchTask(taskId, {
        status: "completed",
        progress: 1,
        result: outcome.result,
        error: "",
        steps: this.completeSteps(this.findTask(taskId)?.steps ?? []),
        logs: this.appendLog(
          this.findTask(taskId)?.logs ?? [],
          "success",
          "Task completed with a stored result"
        ),
        updatedAt: now()
      });
      await this.finishRecord(taskId, "completed", outcome.result, "");
      await logActivity(this.env, {
        kind: "agent",
        title: `${agentDefinition(task.agent).name} completed: ${task.title}`,
        detail: outcome.result.slice(0, 200),
        status: "success"
      });
      return;
    }

    this.patchTask(taskId, {
      status: "failed",
      result: outcome.result,
      error: outcome.error ?? "The agent could not complete the task.",
      steps: this.failSteps(this.findTask(taskId)?.steps ?? []),
      logs: this.appendLog(
        this.findTask(taskId)?.logs ?? [],
        "error",
        outcome.error ?? "Failed"
      ),
      updatedAt: now()
    });
    await this.finishRecord(
      taskId,
      "failed",
      outcome.result,
      outcome.error ?? "Failed"
    );
    await logActivity(this.env, {
      kind: "agent",
      title: `${agentDefinition(task.agent).name} failed: ${task.title}`,
      detail: outcome.error ?? "",
      status: "error"
    });
  }

  private async execute(
    task: AgentTask,
    approved: boolean
  ): Promise<RunOutcome> {
    const controller = new AbortController();
    this.controllers.set(task.id, controller);
    const hooks: RunnerHooks = {
      log: (level: TaskLogLevel, message: string) => {
        const current = this.findTask(task.id);
        if (!current) return;
        this.patchTask(task.id, {
          logs: this.appendLog(current.logs, level, message),
          updatedAt: now()
        });
      },
      progress: (fraction: number) => {
        const current = this.findTask(task.id);
        if (!current) return;
        this.patchTask(task.id, {
          progress: Math.max(current.progress, Math.min(fraction, 1))
        });
      },
      abort: controller.signal,
      approved,
      model: this.state.model || DEFAULT_MODEL,
      delegate: (agent, title, instruction) =>
        this.runChild(agent, title, instruction, task.id, false)
    };

    // Keep the visible step list in sync with progress.
    const stepTimer = setInterval(() => {
      const current = this.findTask(task.id);
      if (!current || current.status !== "running") return;
      const index = Math.min(
        current.steps.length - 1,
        Math.floor(current.progress * current.steps.length)
      );
      this.patchTask(task.id, {
        steps: current.steps.map((step, position) => ({
          ...step,
          status:
            position < index
              ? "done"
              : position === index
                ? "active"
                : "pending"
        }))
      });
    }, 1200);

    try {
      return await executeAgentTask(this.env, task, hooks);
    } catch (error) {
      if (error instanceof TaskCancelledError) {
        return { status: "failed", result: "", error: "Cancelled" };
      }
      return {
        status: "failed",
        result: "",
        error: error instanceof Error ? error.message : String(error)
      };
    } finally {
      clearInterval(stepTimer);
      this.controllers.delete(task.id);
    }
  }

  private pushTask(task: AgentTask): void {
    this.setState({
      ...this.state,
      tasks: [task, ...this.state.tasks].slice(0, MAX_TASKS)
    });
  }

  private findTask(taskId: string): AgentTask | undefined {
    return this.state.tasks.find((task) => task.id === taskId);
  }

  private patchTask(taskId: string, patch: Partial<AgentTask>): void {
    this.setState({
      ...this.state,
      tasks: this.state.tasks.map((task) =>
        task.id === taskId ? { ...task, ...patch } : task
      )
    });
  }

  private appendLog(
    logs: AgentTask["logs"],
    level: TaskLogLevel,
    message: string
  ): AgentTask["logs"] {
    return [
      ...logs,
      {
        id: crypto.randomUUID(),
        ts: now(),
        level,
        message: message.slice(0, 2000)
      }
    ].slice(-MAX_LOGS);
  }

  private completeSteps(steps: AgentTask["steps"]): AgentTask["steps"] {
    return steps.map((step) => ({ ...step, status: "done" as const }));
  }

  private failSteps(steps: AgentTask["steps"]): AgentTask["steps"] {
    let marked = false;
    return steps.map((step) => {
      if (step.status === "active" && !marked) {
        marked = true;
        return { ...step, status: "failed" as const };
      }
      return step;
    });
  }

  private async recordStart(task: AgentTask): Promise<void> {
    await this.env.DB.prepare(
      "INSERT INTO task_history (id, agent, title, instruction, status, project_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, created_at = excluded.created_at"
    )
      .bind(
        task.id,
        task.agent,
        task.title,
        task.instruction,
        "queued",
        task.projectId,
        task.createdAt
      )
      .run();
  }

  private async finishRecord(
    taskId: string,
    status: string,
    result: string,
    error: string
  ): Promise<void> {
    await this.env.DB.prepare(
      "UPDATE task_history SET status = ?, result = ?, finished_at = ? WHERE id = ?"
    )
      .bind(status, (result || error).slice(0, 8000), Date.now(), taskId)
      .run();
  }
}
