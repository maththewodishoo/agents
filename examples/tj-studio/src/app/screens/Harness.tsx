import { useState } from "react";
import type { Bootstrap, HarnessPrompt, HarnessRun } from "../../shared";
import { api, errorMessage, formatRelative, useResource } from "../api";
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
  Markdown,
  Page,
  SectionHeader,
  Sheet,
  toast
} from "../ui-bits";

export function HarnessScreen({
  bootstrap,
  navigate
}: {
  bootstrap: Bootstrap;
  navigate: Navigate;
}) {
  const harness = useResource<{ prompts: HarnessPrompt[]; runs: HarnessRun[] }>(
    "/api/harness"
  );
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>("");
  const [cases, setCases] = useState("Write a haiku about the sea ||| wave");
  const [model, setModel] = useState(bootstrap.assistantModel);
  const [run, setRun] = useState<HarnessRun | null>(null);

  const createPrompt = async () => {
    if (!name.trim() || !body.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/harness/prompts", {
        method: "POST",
        body: JSON.stringify({ name, body, notes })
      });
      setCreating(false);
      setName("");
      setBody("");
      setNotes("");
      await harness.reload();
      toast("Prompt version saved.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const runEval = async () => {
    if (!selected || busy) return;
    const parsed = cases
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [input, expected] = line.split("|||");
        return { input: input.trim(), expected: (expected ?? "").trim() };
      })
      .filter((entry) => entry.input.length > 0)
      .slice(0, 10);
    if (parsed.length === 0) {
      toast("Add at least one case as: input ||| expected phrase", "error");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api<{ run: HarnessRun }>("/api/harness/run", {
        method: "POST",
        body: JSON.stringify({
          promptVersionId: selected,
          model,
          cases: parsed
        })
      });
      setRun(result.run);
      await harness.reload();
      toast(
        `Evaluated ${result.run.cases} case(s): ${result.run.passed} passed.`,
        result.run.passed === result.run.cases ? "success" : "info"
      );
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Evaluation"
      subtitle="Prompt versions, regression runs, outcomes"
      onBack={() => navigate("home")}
      right={
        <button
          type="button"
          className="icon-btn"
          aria-label="New prompt version"
          onClick={() => setCreating(true)}
        >
          <Icon name="plus" size={18} />
        </button>
      }
    >
      <InfoNote>
        This is Harness²-inspired tooling, independently implemented: versioned
        prompts, repeatable cases, stored outcomes and pass rates. It is not the
        Google Research Harness² project, and scores reflect only the exact
        substring check documented below.
      </InfoNote>

      <SectionHeader title="Prompt library" icon="brain" />
      {harness.error ? <ErrorNote>{harness.error}</ErrorNote> : null}
      {!harness.data || harness.data.prompts.length === 0 ? (
        <Card>
          <Empty
            icon="brain"
            title="No prompt versions"
            detail="Save a system prompt, then evaluate it against cases."
          />
        </Card>
      ) : (
        <div className="stack">
          {harness.data.prompts.map((prompt) => (
            <button
              key={prompt.id}
              type="button"
              aria-label={`${prompt.name}, version ${prompt.version}${prompt.notes ? `, ${prompt.notes}` : ""}`}
              className={`project-row ${selected === prompt.id ? "card" : ""}`}
              onClick={() => setSelected(prompt.id)}
              style={
                selected === prompt.id
                  ? { borderColor: "rgba(62,232,255,.55)" }
                  : undefined
              }
            >
              <span className="thumb" style={{ width: 38, height: 38 }}>
                <span
                  style={{
                    display: "grid",
                    placeItems: "center",
                    height: "100%",
                    color: "var(--violet)"
                  }}
                >
                  <Icon name="brain" size={17} />
                </span>
              </span>
              <span className="grow">
                <span className="row between">
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                    {prompt.name} · v{prompt.version}
                  </span>
                  {prompt.lastScore !== null ? (
                    <Badge tone={prompt.lastScore === 100 ? "ok" : "warn"}>
                      {prompt.lastScore}%
                    </Badge>
                  ) : (
                    <Badge>unscored</Badge>
                  )}
                </span>
                <span
                  className="tiny"
                  style={{ display: "block", marginTop: 3 }}
                >
                  {prompt.runs} run{prompt.runs === 1 ? "" : "s"} ·{" "}
                  {formatRelative(prompt.createdAt)}
                  {selected === prompt.id ? " · selected" : ""}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      <SectionHeader title="Run an evaluation" icon="play" />
      <Card className="pad stack">
        <Field label="Prompt version">
          <select
            className="select"
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choose a saved prompt</option>
            {(harness.data?.prompts ?? []).map((prompt) => (
              <option key={prompt.id} value={prompt.id}>
                {prompt.name} v{prompt.version}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Model">
          <select
            className="select"
            value={model}
            onChange={(event) => setModel(event.target.value)}
          >
            {bootstrap.models.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cases — one per line: input ||| expected phrase">
          <textarea
            className="textarea"
            value={cases}
            onChange={(event) => setCases(event.target.value)}
            style={{ fontSize: 12 }}
          />
        </Field>
        <Button
          variant="primary"
          block
          loading={busy}
          disabled={!selected}
          onClick={runEval}
        >
          <Icon name="play" size={14} filled /> Run{" "}
          {cases.split("\n").filter(Boolean).length || 0} case(s)
        </Button>
        <div className="tiny">
          A case passes only when the model output contains the expected phrase
          (case-insensitive). Empty expectations always fail, so no silent
          passes. Every output is stored for regression review.
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </Card>

      {run ? (
        <>
          <SectionHeader
            title={`Latest result · ${run.passed}/${run.cases}`}
            icon="check"
          />
          <div className="stack">
            {run.results.map((result, index) => (
              <Card key={index} className="pad stack">
                <div className="row between">
                  <span className="tiny">Case {index + 1}</span>
                  <Badge tone={result.pass ? "ok" : "err"}>
                    {result.pass ? "pass" : "fail"}
                  </Badge>
                </div>
                <div className="tiny">
                  <strong>Input:</strong> {result.input}
                </div>
                <div className="tiny">
                  <strong>Expected:</strong> {result.expected || "(none)"}
                </div>
                <details>
                  <summary className="muted">Output</summary>
                  <Markdown text={result.output} />
                </details>
                <div className="tiny">{result.notes}</div>
              </Card>
            ))}
          </div>
        </>
      ) : null}

      <SectionHeader title="Recent runs" icon="clock" />
      <Card className="pad">
        {!harness.data || harness.data.runs.length === 0 ? (
          <div className="muted">No evaluation runs stored yet.</div>
        ) : (
          harness.data.runs.slice(0, 10).map((entry) => (
            <div key={entry.id} className="list-row">
              <Badge tone={entry.passed === entry.cases ? "ok" : "warn"}>
                {entry.passed}/{entry.cases}
              </Badge>
              <div className="grow">
                <div style={{ fontSize: 12.5 }}>
                  {entry.model.split("/").pop()}
                </div>
                <div className="tiny">{formatRelative(entry.createdAt)}</div>
              </div>
            </div>
          ))
        )}
      </Card>

      <Sheet
        open={creating}
        title="New prompt version"
        onClose={() => setCreating(false)}
      >
        <div className="stack">
          <Field label="Prompt name (versions share a name)">
            <input
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Agent code review prompt"
            />
          </Field>
          <Field label="System prompt">
            <textarea
              className="textarea"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="You are a precise code reviewer…"
              maxLength={8000}
            />
          </Field>
          <Field label="Notes">
            <input
              className="input"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="What changed in this version?"
              maxLength={600}
            />
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button variant="primary" block loading={busy} onClick={createPrompt}>
            Save new version
          </Button>
        </div>
      </Sheet>
    </Page>
  );
}
