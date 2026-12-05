import { useState } from "react";
import type { MemoryView } from "../../shared";
import { api, errorMessage, formatRelative, useResource } from "../api";
import type { Navigate } from "../types";
import {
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
  WarnNote,
  toast
} from "../ui-bits";

const KINDS = [
  "note",
  "decision",
  "preference",
  "instruction",
  "skill"
] as const;

export function MemoryScreen({ navigate }: { navigate: Navigate }) {
  const list = useResource<{ memories: MemoryView[] }>("/api/memory");
  const [editing, setEditing] = useState<MemoryView | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [kind, setKind] = useState<string>("note");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = (entry: MemoryView | "new") => {
    setEditing(entry);
    setError("");
    if (entry === "new") {
      setTitle("");
      setContent("");
      setKind("note");
    } else {
      setTitle(entry.title);
      setContent(entry.content);
      setKind(entry.kind);
    }
  };

  const save = async () => {
    if (!title.trim() || !content.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      if (editing === "new") {
        await api("/api/memory", {
          method: "POST",
          body: JSON.stringify({ title, content, kind })
        });
      } else if (editing) {
        await api(`/api/memory/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({ title, content, kind })
        });
      }
      setEditing(null);
      await list.reload();
      toast("Memory saved.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const togglePin = async (entry: MemoryView) => {
    try {
      await api(`/api/memory/${entry.id}`, {
        method: "PATCH",
        body: JSON.stringify({ pinned: !entry.pinned })
      });
      await list.reload();
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  const remove = async (entry: MemoryView) => {
    if (!window.confirm(`Delete "${entry.title}" from studio memory?`)) return;
    try {
      await api(`/api/memory/${entry.id}`, { method: "DELETE" });
      await list.reload();
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  const clearAll = async () => {
    if (
      !window.confirm(
        "Clear all studio memory? Projects, tasks and media are not affected."
      )
    ) {
      return;
    }
    try {
      await api("/api/memory?all=1", { method: "DELETE" });
      await list.reload();
      toast("All memory cleared.", "success");
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  return (
    <Page
      title="Memory Centre"
      subtitle="Project decisions, instructions and preferences"
      onBack={() => navigate("home")}
      right={
        <button
          type="button"
          className="icon-btn"
          aria-label="Add memory"
          onClick={() => open("new")}
        >
          <Icon name="plus" size={18} />
        </button>
      }
    >
      <InfoNote>
        Memory is stored in your D1 database and can be read by the assistant
        and agents. Never store passwords or API keys here — provider keys
        belong in Settings → Providers, where they are encrypted.
      </InfoNote>

      <SectionHeader
        title={`Entries (${list.data?.memories.length ?? 0})`}
        icon="brain"
        action="Add"
        onAction={() => open("new")}
      />

      {list.error ? <ErrorNote>{list.error}</ErrorNote> : null}

      {!list.data || list.data.memories.length === 0 ? (
        <Card>
          <Empty
            icon="brain"
            title="Memory is empty"
            detail="Save a project decision or a standing instruction so agents can reuse it."
          />
        </Card>
      ) : (
        <div className="stack">
          {list.data.memories.map((entry) => (
            <Card key={entry.id} className="pad stack">
              <div className="row between">
                <span className="badge info">{entry.kind}</span>
                <div className="row" style={{ gap: 2 }}>
                  <button
                    type="button"
                    className="mini-btn"
                    aria-label={entry.pinned ? "Unpin" : "Pin"}
                    onClick={() => void togglePin(entry)}
                    style={{ color: entry.pinned ? "var(--gold)" : undefined }}
                  >
                    <Icon name="crown" size={15} />
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    aria-label="Edit memory"
                    onClick={() => open(entry)}
                  >
                    <Icon name="edit" size={15} />
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    aria-label="Delete memory"
                    onClick={() => void remove(entry)}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              </div>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                  {entry.title}
                </div>
                <div
                  className="muted"
                  style={{ whiteSpace: "pre-wrap", marginTop: 4 }}
                >
                  {entry.content}
                </div>
              </div>
              <div className="tiny">
                Updated {formatRelative(entry.updatedAt)}
              </div>
            </Card>
          ))}
        </div>
      )}

      {list.data && list.data.memories.length > 0 ? (
        <>
          <SectionHeader title="Danger zone" icon="alert" />
          <Card className="pad stack">
            <WarnNote>
              Clearing memory removes every saved note, decision and
              instruction. This cannot be undone.
            </WarnNote>
            <Button variant="danger" block onClick={clearAll}>
              <Icon name="trash" size={14} /> Clear project memory
            </Button>
          </Card>
        </>
      ) : null}

      <Sheet
        open={editing !== null}
        title={editing === "new" ? "New memory" : "Edit memory"}
        onClose={() => setEditing(null)}
      >
        <div className="stack">
          <Field label="Title">
            <input
              className="input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={160}
              placeholder="Always use Tailwind for generated sites"
            />
          </Field>
          <Field label="Kind">
            <select
              className="select"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              {KINDS.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Content">
            <textarea
              className="textarea"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              maxLength={8000}
              placeholder="Describe the decision, preference or instruction…"
            />
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button variant="primary" block loading={busy} onClick={save}>
            Save memory
          </Button>
        </div>
      </Sheet>
    </Page>
  );
}
