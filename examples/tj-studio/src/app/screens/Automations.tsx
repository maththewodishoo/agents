import { useState } from "react";
import type { AgentId, AutomationView, Bootstrap } from "../../shared";
import { api, errorMessage, formatRelative, useResource } from "../api";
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
  InfoNote,
  Page,
  SectionHeader,
  Sheet,
  toast
} from "../ui-bits";

export function AutomationsScreen({
  bootstrap,
  refresh,
  navigate
}: {
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  navigate: Navigate;
}) {
  const studio = useStudio();
  const list = useResource<{ automations: AutomationView[] }>(
    "/api/automations"
  );
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [instruction, setInstruction] = useState("");
  const [agent, setAgent] = useState<AgentId>("researcher");
  const [interval, setInterval] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const create = async () => {
    if (!name.trim() || !instruction.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/automations", {
        method: "POST",
        body: JSON.stringify({
          name,
          instruction,
          agent,
          intervalMinutes: interval
        })
      });
      setCreating(false);
      setName("");
      setInstruction("");
      await list.reload();
      await refresh();
      toast("Automation registered.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (entry: AutomationView) => {
    try {
      await api(`/api/automations/${entry.id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !entry.enabled })
      });
      await list.reload();
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  const remove = async (entry: AutomationView) => {
    if (!window.confirm(`Delete automation "${entry.name}"?`)) return;
    try {
      await api(`/api/automations/${entry.id}`, { method: "DELETE" });
      await list.reload();
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  const runNow = async (entry: AutomationView) => {
    try {
      await studio.call("createTask", [
        {
          agent: entry.agent,
          title: entry.name,
          instruction: entry.instruction
        }
      ]);
      toast("Task queued. Watch it in Agents.", "success");
      navigate("agents");
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  return (
    <Page
      title="Automations"
      subtitle="Approved recurring work"
      onBack={() => navigate("home")}
      right={
        <button
          type="button"
          className="icon-btn"
          aria-label="New automation"
          onClick={() => setCreating(true)}
        >
          <Icon name="plus" size={18} />
        </button>
      }
    >
      <InfoNote>
        A Durable Object alarm checks due automations every five minutes, so a
        schedule can start up to five minutes late. Automations you create here
        are explicit; when the Automation agent proposes one, it waits for your
        approval.
      </InfoNote>

      {list.error ? <ErrorNote>{list.error}</ErrorNote> : null}

      <SectionHeader
        title={`Schedules (${list.data?.automations.length ?? 0})`}
        icon="clock"
        action="New"
        onAction={() => setCreating(true)}
      />

      {!list.data || list.data.automations.length === 0 ? (
        <Card>
          <Empty
            icon="clock"
            title="No automations"
            detail="Schedule recurring research, reviews or monitoring."
          />
        </Card>
      ) : (
        <div className="stack">
          {list.data.automations.map((entry) => (
            <Card key={entry.id} className="pad stack">
              <div className="row between">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                    {entry.name}
                  </div>
                  <div className="tiny">
                    {entry.agent} · every {entry.intervalMinutes} min · last run{" "}
                    {formatRelative(entry.lastRunAt)}
                  </div>
                </div>
                <Badge tone={entry.enabled ? "ok" : "warn"}>
                  {entry.enabled ? "on" : "paused"}
                </Badge>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {entry.instruction.slice(0, 200)}
              </div>
              <div className="btn-row">
                <Button size="small" onClick={() => void runNow(entry)}>
                  <Icon name="play" size={12} filled /> Run now
                </Button>
                <Button
                  size="small"
                  variant="ghost"
                  onClick={() => void toggle(entry)}
                >
                  {entry.enabled ? "Pause" : "Resume"}
                </Button>
                <Button
                  size="small"
                  variant="danger"
                  onClick={() => void remove(entry)}
                >
                  <Icon name="trash" size={12} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Sheet
        open={creating}
        title="New automation"
        onClose={() => setCreating(false)}
      >
        <div className="stack">
          <Field label="Name">
            <input
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Morning AI news brief"
            />
          </Field>
          <Field label="Instruction">
            <textarea
              className="textarea"
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
              placeholder="Research the latest Cloudflare AI announcements and summarise the three most relevant."
            />
          </Field>
          <Field label="Agent">
            <select
              className="select"
              value={agent}
              onChange={(event) => setAgent(event.target.value as AgentId)}
            >
              {bootstrap.agents
                .filter((entry) => entry.id !== "chief")
                .map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Every N minutes (5–10080)">
            <input
              className="input"
              type="number"
              min={5}
              max={10080}
              value={interval}
              onChange={(event) => setInterval(Number(event.target.value))}
            />
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button variant="primary" block loading={busy} onClick={create}>
            <Icon name="clock" size={14} /> Create automation
          </Button>
        </div>
      </Sheet>
    </Page>
  );
}
