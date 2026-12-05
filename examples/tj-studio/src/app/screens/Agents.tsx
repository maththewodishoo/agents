import { useState } from "react";
import type { AgentId, AgentTask, Bootstrap } from "../../shared";
import { errorMessage, formatRelative, statusTone } from "../api";
import { useStudio } from "../studio";
import type { Navigate } from "../types";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Icon,
  Markdown,
  Page,
  ProgressBar,
  SectionHeader,
  Sheet,
  toast
} from "../ui-bits";

const AGENT_ICONS: Record<AgentId, Parameters<typeof Icon>[0]["name"]> = {
  chief: "crown",
  engineer: "terminal",
  debugger: "alert",
  researcher: "search",
  browser: "external",
  github: "github",
  uiux: "image",
  testing: "shield",
  automation: "settings",
  media: "play"
};

const AGENT_ACCENTS: Record<AgentId, string> = {
  chief: "#f5c542",
  engineer: "#3ee8ff",
  debugger: "#ff5d73",
  researcher: "#38bdf8",
  browser: "#34e39b",
  github: "#a78bfa",
  uiux: "#f472b6",
  testing: "#fbbf24",
  automation: "#22d3ee",
  media: "#c084fc"
};

const PLACEHOLDERS: Partial<Record<AgentId, string>> = {
  chief:
    "Ship a small landing page and research the best free AI image model for it.",
  engineer: "Build a dark-mode pricing section in React with three tiers.",
  debugger:
    "My Worker throws 'Durable Object reset because its code was updated'. Logs and config attached below…",
  researcher:
    "Research the current Workers AI text-to-image models. https://developers.cloudflare.com/workers-ai/models/",
  browser:
    "Summarise https://developers.cloudflare.com/workers/ and list the free-tier limits.",
  github: "Review owner/repo and explain the structure.",
  uiux: "Design a mobile dashboard for an AI studio with a bottom nav and agent roster.",
  testing: "Run the test suite for the current project and report failures.",
  automation:
    "Every 6 hours, research AI studio news and summarise it with the researcher agent.",
  media: "A cinematic robot engineer in a neon studio, cyan and violet lighting"
};

export function AgentsScreen({
  bootstrap,
  refresh,
  navigate
}: {
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  navigate: Navigate;
}) {
  const studio = useStudio();
  const [agent, setAgent] = useState<AgentId>("chief");
  const [instruction, setInstruction] = useState("");
  const [projectId, setProjectId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [logsFor, setLogsFor] = useState<AgentTask | null>(null);

  const definition = bootstrap.agents.find((entry) => entry.id === agent);
  const model =
    studio.state.model ||
    bootstrap.assistantModel ||
    "default Workers AI model";

  const submit = async () => {
    if (!instruction.trim() || pending) return;
    setPending(true);
    setError("");
    try {
      await studio.call("createTask", [
        {
          agent,
          instruction: instruction.trim(),
          projectId: projectId || undefined
        }
      ]);
      setInstruction("");
      toast("Task queued. Execution starts now.", "success");
      void refresh();
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      toast(message, "error");
    } finally {
      setPending(false);
    }
  };

  const act = async (method: string, taskId: string) => {
    try {
      await studio.call(method, [taskId]);
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  return (
    <Page
      title="AI Agents"
      subtitle="Real execution, not scripted replies"
      onBack={() => navigate("home")}
      right={
        <Badge tone={studio.connected ? "ok" : "warn"}>
          {studio.connected ? "Live" : "Connecting"}
        </Badge>
      }
    >
      <Card className="pad stack">
        <div className="row between">
          <div className="section-title">
            <Icon name="bot" size={17} /> New task
          </div>
          <div className="tiny">Model · {model.split("/").pop()}</div>
        </div>

        <div className="chip-row">
          {bootstrap.agents.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={`chip ${entry.id === agent ? "active" : ""}`}
              onClick={() => setAgent(entry.id)}
              style={
                entry.id === agent
                  ? { borderColor: AGENT_ACCENTS[entry.id] }
                  : undefined
              }
            >
              {entry.name.replace(" Agent", "")}
            </button>
          ))}
        </div>

        {definition ? (
          <div className="tiny" style={{ lineHeight: 1.6 }}>
            {definition.role}. Needs approval for:{" "}
            {definition.needsApproval.length > 0
              ? definition.needsApproval.join(", ")
              : "nothing"}
            .
          </div>
        ) : null}

        <Field label="Instruction">
          <textarea
            className="textarea"
            value={instruction}
            maxLength={8000}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder={PLACEHOLDERS[agent] ?? "Describe the task precisely…"}
          />
        </Field>

        {bootstrap.projects.length > 0 ? (
          <Field label="Project context (optional)">
            <select
              className="select"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
            >
              <option value="">No project context</option>
              {bootstrap.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}

        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <div className="btn-row">
          <Button variant="primary" onClick={submit} loading={pending}>
            <Icon name="play" size={15} filled /> Run{" "}
            {definition?.name ?? "agent"}
          </Button>
          <Button variant="ghost" onClick={() => navigate("automations")}>
            <Icon name="clock" size={15} /> Automations
          </Button>
        </div>
        <div className="tiny">
          Results are only marked complete when the agent produced a stored
          result. Sensitive actions pause for your approval.
        </div>
      </Card>

      <SectionHeader
        title="Tasks"
        icon="layers"
        action={studio.tasks.length > 0 ? "Clear finished" : undefined}
        onAction={() => void act("clearFinished", "")}
      />

      {studio.tasks.length === 0 ? (
        <Card>
          <Empty
            icon="bot"
            title="No agent tasks yet"
            detail="Pick a specialist above and describe a real task."
          />
        </Card>
      ) : (
        <div className="stack">
          {studio.tasks.map((task) => (
            <Card key={task.id} className="pad stack">
              <div className="row between">
                <div className="row" style={{ gap: 9 }}>
                  <span
                    className="agent-ring"
                    style={{
                      width: 34,
                      height: 34,
                      margin: 0,
                      ["--accent" as string]: AGENT_ACCENTS[task.agent]
                    }}
                  >
                    <Icon name={AGENT_ICONS[task.agent]} size={16} />
                  </span>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      {task.title}
                    </div>
                    <div className="tiny">
                      {task.agent} · {formatRelative(task.updatedAt)}
                      {task.parentId ? " · delegated" : ""}
                    </div>
                  </div>
                </div>
                <Badge tone={statusTone(task.status)}>
                  {task.status.replace("_", " ")}
                </Badge>
              </div>

              {task.status === "running" || task.status === "queued" ? (
                <>
                  <ProgressBar value={task.progress} />
                  <div className="steps">
                    {task.steps.map((step) => (
                      <div key={step.label} className={`step ${step.status}`}>
                        <span className="step-dot">
                          {step.status === "done"
                            ? "✓"
                            : step.status === "failed"
                              ? "!"
                              : ""}
                        </span>
                        {step.label}
                      </div>
                    ))}
                  </div>
                </>
              ) : null}

              {task.status === "waiting_approval" && task.approval ? (
                <div className="warn-note">
                  <strong>Approval needed:</strong> {task.approval.summary}
                  <div className="btn-row" style={{ marginTop: 10 }}>
                    <Button
                      variant="gold"
                      size="small"
                      onClick={() => void act("approveTask", task.id)}
                    >
                      <Icon name="check" size={13} /> Approve
                    </Button>
                    <Button
                      variant="danger"
                      size="small"
                      onClick={() => void act("rejectTask", task.id)}
                    >
                      <Icon name="close" size={13} /> Reject
                    </Button>
                  </div>
                </div>
              ) : null}

              {task.error ? <ErrorNote>{task.error}</ErrorNote> : null}

              {task.result ? (
                <div
                  style={{
                    maxHeight: task.status === "completed" ? 340 : 200,
                    overflowY: "auto"
                  }}
                >
                  <Markdown text={task.result} />
                </div>
              ) : null}

              <div className="btn-row">
                <Button
                  variant="ghost"
                  size="small"
                  onClick={() => setLogsFor(task)}
                >
                  <Icon name="terminal" size={13} /> Logs ({task.logs.length})
                </Button>
                {task.status === "running" || task.status === "queued" ? (
                  <Button
                    variant="danger"
                    size="small"
                    onClick={() => void act("cancelTask", task.id)}
                  >
                    <Icon name="stop" size={12} /> Cancel
                  </Button>
                ) : null}
                {task.status === "failed" || task.status === "cancelled" ? (
                  <Button
                    size="small"
                    onClick={() => void act("retryTask", task.id)}
                  >
                    <Icon name="refresh" size={13} /> Retry
                  </Button>
                ) : null}
                {task.status === "completed" ? (
                  <Button
                    size="small"
                    onClick={() => {
                      setAgent(task.agent);
                      setInstruction(task.instruction);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <Icon name="copy" size={13} /> Reuse
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="small"
                  onClick={() => void act("deleteTask", task.id)}
                >
                  <Icon name="trash" size={13} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <SectionHeader title="Specialists" icon="sparkle" />
      <div className="stack">
        {bootstrap.agents.map((entry) => (
          <Card key={entry.id} className="pad">
            <div className="row" style={{ gap: 10 }}>
              <span
                className="agent-ring"
                style={{
                  width: 38,
                  height: 38,
                  margin: 0,
                  ["--accent" as string]: AGENT_ACCENTS[entry.id]
                }}
              >
                <Icon name={AGENT_ICONS[entry.id]} size={18} />
              </span>
              <div className="grow">
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  {entry.name}
                </div>
                <div className="tiny">{entry.role}</div>
              </div>
              <Badge tone="ok">Available</Badge>
            </div>
            <div className="tiny" style={{ marginTop: 8 }}>
              {entry.capabilities.join(" · ")}
            </div>
          </Card>
        ))}
      </div>

      <Sheet
        open={Boolean(logsFor)}
        title={logsFor ? `${logsFor.agent} logs` : "Logs"}
        onClose={() => setLogsFor(null)}
      >
        <div className="stack">
          {logsFor?.logs.length === 0 ? (
            <div className="muted">No log entries yet.</div>
          ) : (
            logsFor?.logs.map((log) => (
              <div key={log.id} className={`log ${log.level}`}>
                <span className="tiny">
                  {new Date(log.ts).toLocaleTimeString()} ·{" "}
                </span>
                {log.message}
              </div>
            ))
          )}
        </div>
      </Sheet>
    </Page>
  );
}
