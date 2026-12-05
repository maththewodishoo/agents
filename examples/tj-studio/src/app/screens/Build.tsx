import { useEffect, useState } from "react";
import type { Bootstrap, ProjectView } from "../../shared";
import {
  api,
  errorMessage,
  formatRelative,
  statusTone,
  useResource
} from "../api";
import type { Navigate } from "../types";
import {
  Badge,
  Button,
  Card,
  CopyButton,
  Empty,
  ErrorNote,
  Field,
  Icon,
  Page,
  SectionHeader,
  Sheet,
  WarnNote,
  toast
} from "../ui-bits";

export function BuildScreen({
  bootstrap,
  refresh,
  selectedProject,
  setSelectedProject,
  navigate
}: {
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  selectedProject: string | null;
  setSelectedProject: (id: string | null) => void;
  navigate: Navigate;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState("website");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const project = useResource<{ project: ProjectView }>(
    selectedProject ? `/api/projects/${selectedProject}` : null
  );

  useEffect(() => {
    if (!selectedProject) project.setData(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProject]);

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ project: ProjectView }>("/api/projects", {
        method: "POST",
        body: JSON.stringify({ name, description, kind })
      });
      setName("");
      setDescription("");
      setCreating(false);
      setSelectedProject(result.project.id);
      await refresh();
      toast("Project created. Describe what to build.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (selectedProject && project.data) {
    return (
      <ProjectDetail
        project={project.data.project}
        models={bootstrap.models}
        defaultModel={bootstrap.assistantModel}
        onChanged={() => {
          void project.reload();
          void refresh();
        }}
        onDeleted={async () => {
          setSelectedProject(null);
          await refresh();
        }}
        onBack={() => setSelectedProject(null)}
      />
    );
  }

  return (
    <Page
      title="Build"
      subtitle="Describe it · generate it · preview it · ship it"
      onBack={() => navigate("home")}
      right={
        <button
          type="button"
          className="icon-btn"
          aria-label="New project"
          onClick={() => setCreating(true)}
        >
          <Icon name="plus" size={18} />
        </button>
      }
    >
      {selectedProject && project.loading ? (
        <div className="stack">
          <div className="skeleton" style={{ height: 60 }} />
          <div className="skeleton" style={{ height: 120 }} />
        </div>
      ) : null}
      {project.error ? <ErrorNote>{project.error}</ErrorNote> : null}

      <Card className="pad stack">
        <div className="row" style={{ gap: 9 }}>
          <Icon name="sparkle" size={18} />
          <div className="title-md">How the builder works</div>
        </div>
        <div className="muted">
          The builder asks the configured model for a plan and complete files,
          saves them to the database, and renders the generated{" "}
          <code>index.html</code> in a sandboxed preview. Deployment commits the
          files to a GitHub repository you authorize.
        </div>
        <div className="tiny">
          No fake previews: if the model does not return an{" "}
          <code>index.html</code>, the preview says so.
        </div>
      </Card>

      {bootstrap.projects.length === 0 ? (
        <Card style={{ marginTop: 14 }}>
          <Empty
            icon="folder"
            title="No projects yet"
            detail="Create your first project, then ask the builder to write it."
          />
        </Card>
      ) : (
        <div className="stack" style={{ marginTop: 14 }}>
          {bootstrap.projects.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="project-row"
              onClick={() => setSelectedProject(entry.id)}
            >
              <span className="thumb" />
              <span className="grow">
                <span className="row between">
                  <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                    {entry.name}
                  </span>
                  <Badge tone={statusTone(entry.status)}>{entry.status}</Badge>
                </span>
                <span
                  className="muted"
                  style={{ display: "block", marginTop: 3 }}
                >
                  {entry.kind} · {entry.files.length} file
                  {entry.files.length === 1 ? "" : "s"} ·{" "}
                  {formatRelative(entry.updatedAt)}
                </span>
              </span>
              <Icon name="chevron" size={16} />
            </button>
          ))}
        </div>
      )}

      <Button variant="primary" block onClick={() => setCreating(true)}>
        <Icon name="plus" size={16} /> Start new project
      </Button>

      <Sheet
        open={creating}
        title="New project"
        onClose={() => setCreating(false)}
      >
        <div className="stack">
          <Field label="Project name">
            <input
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Viral Celebrity Studio"
              maxLength={120}
            />
          </Field>
          <Field label="What is it?">
            <textarea
              className="textarea"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="A mobile-first dashboard for tracking creator campaigns…"
              maxLength={4000}
            />
          </Field>
          <Field label="Type">
            <select
              className="select"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="website">Website</option>
              <option value="app">Application</option>
              <option value="api">API service</option>
              <option value="other">Other</option>
            </select>
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button variant="primary" block loading={busy} onClick={create}>
            Create project
          </Button>
        </div>
      </Sheet>
    </Page>
  );
}

function ProjectDetail({
  project,
  models,
  defaultModel,
  onChanged,
  onDeleted,
  onBack
}: {
  project: ProjectView;
  models: Bootstrap["models"];
  defaultModel: string;
  onChanged: () => void;
  onDeleted: () => Promise<void>;
  onBack: () => void;
}) {
  const [instruction, setInstruction] = useState(
    project.description || "Build the first complete version of this project."
  );
  const [model, setModel] = useState(project.model || defaultModel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState("");
  const [repo, setRepo] = useState(project.repo ?? "");
  const [confirmDeploy, setConfirmDeploy] = useState(false);
  const [previewKey, setPreviewKey] = useState(() => Date.now());
  const [viewFile, setViewFile] = useState<string | null>(null);
  const [showPlan, setShowPlan] = useState(false);

  const generate = async () => {
    if (!instruction.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{
        project: ProjectView;
        answer: string;
        savedFiles: string[];
      }>(`/api/projects/${project.id}/generate`, {
        method: "POST",
        body: JSON.stringify({ instruction, model })
      });
      setAnswer(result.answer);
      setPreviewKey(Date.now());
      if (result.savedFiles.length === 0) {
        toast(
          "The model returned no file blocks. Check the response and try again.",
          "error"
        );
      } else {
        toast(`Saved ${result.savedFiles.length} file(s).`, "success");
      }
      onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const deploy = async () => {
    if (!confirmDeploy || !repo.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ commits: string[] }>(
        `/api/projects/${project.id}/deploy`,
        {
          method: "POST",
          body: JSON.stringify({
            repo: repo.trim(),
            confirm: true,
            message: `TJ Studio: ${project.name}`
          })
        }
      );
      toast(`Committed ${result.commits.length} file(s).`, "success");
      setConfirmDeploy(false);
      onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${project.name}" and its files?`)) return;
    try {
      await api(`/api/projects/${project.id}`, { method: "DELETE" });
      await onDeleted();
      toast("Project deleted.", "success");
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  const selectedFile = project.files.find((file) => file.path === viewFile);

  return (
    <Page
      title={project.name}
      subtitle={`${project.kind} · updated ${formatRelative(project.updatedAt)}`}
      onBack={onBack}
      right={<Badge tone={statusTone(project.status)}>{project.status}</Badge>}
    >
      <Card className="pad stack">
        <Field label="What should the builder do?">
          <textarea
            className="textarea"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            maxLength={8000}
            placeholder="Build a landing page with a hero, pricing and FAQ…"
          />
        </Field>
        <Field label="Model">
          <select
            className="select"
            value={model}
            onChange={(event) => setModel(event.target.value)}
          >
            {[...models]
              .concat(
                models.some((entry) => entry.id === model)
                  ? []
                  : [
                      {
                        id: model,
                        label: model,
                        provider: "default",
                        vision: false,
                        free: true
                      }
                    ]
              )
              .map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
          </select>
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Button variant="primary" block loading={busy} onClick={generate}>
          <Icon name="sparkle" size={16} /> Generate / modify
        </Button>
        <div className="tiny">
          Generation rewrites files returned by the model and keeps other files.
        </div>
      </Card>

      {project.plan ? (
        <Card className="pad stack" style={{ marginTop: 12 }}>
          <div className="row between">
            <div className="section-title">
              <Icon name="brain" size={16} /> Implementation plan
            </div>
            <button
              type="button"
              className="section-action"
              onClick={() => setShowPlan((value) => !value)}
            >
              {showPlan ? "Hide" : "Show"}
            </button>
          </div>
          {showPlan ? <div className="muted">{project.plan}</div> : null}
        </Card>
      ) : null}

      <SectionHeader title="Preview" icon="image" />
      <Card className="pad stack">
        {project.files.length === 0 ? (
          <div className="muted">
            No files generated yet. A preview appears once an index.html exists.
          </div>
        ) : (
          <iframe
            key={previewKey}
            className="preview-frame"
            title={`${project.name} preview`}
            src={`/api/projects/${project.id}/preview?v=${previewKey}`}
            sandbox="allow-scripts allow-forms"
          />
        )}
        <div className="btn-row">
          <Button
            size="small"
            variant="ghost"
            onClick={() => setPreviewKey(Date.now())}
          >
            <Icon name="refresh" size={13} /> Reload preview
          </Button>
          <a
            className="btn small ghost"
            href={`/api/projects/${project.id}/preview`}
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "none" }}
          >
            <Icon name="external" size={13} /> Open
          </a>
        </div>
      </Card>

      <SectionHeader title={`Files (${project.files.length})`} icon="file" />
      {project.files.length === 0 ? (
        <Card>
          <Empty
            icon="file"
            title="No files yet"
            detail="Generate the project first."
          />
        </Card>
      ) : (
        <div className="stack">
          {project.files.map((file) => (
            <button
              key={file.path}
              type="button"
              className="project-row"
              onClick={() => setViewFile(file.path)}
            >
              <span
                className="thumb"
                style={{ width: 34, height: 34, borderRadius: 9 }}
              >
                <span
                  style={{
                    display: "grid",
                    placeItems: "center",
                    height: "100%",
                    color: "var(--cyan)"
                  }}
                >
                  <Icon name="file" size={16} />
                </span>
              </span>
              <span className="grow">
                <span style={{ fontSize: 12.5, fontWeight: 650 }}>
                  {file.path}
                </span>
                <span className="tiny" style={{ display: "block" }}>
                  {file.content.length.toLocaleString()} chars
                </span>
              </span>
              <Icon name="chevron" size={15} />
            </button>
          ))}
        </div>
      )}

      {answer ? (
        <details style={{ marginTop: 12 }}>
          <summary className="muted" style={{ padding: "6px 2px" }}>
            Raw builder response
          </summary>
          <pre className="code-view">{answer}</pre>
        </details>
      ) : null}

      <SectionHeader title="Ship to GitHub" icon="github" />
      <Card className="pad stack">
        <Field label="Repository (owner/name)">
          <input
            className="input"
            value={repo}
            onChange={(event) => setRepo(event.target.value)}
            placeholder="maththewodishoo/tj-studio-site"
          />
        </Field>
        <WarnNote>
          This writes every project file to that repository. The action is
          irreversible from here; confirm before committing.
        </WarnNote>
        <label className="row" style={{ gap: 8, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={confirmDeploy}
            onChange={(event) => setConfirmDeploy(event.target.checked)}
          />
          I authorize committing these files to {repo || "the repository"}.
        </label>
        <Button
          variant="gold"
          block
          loading={busy}
          disabled={
            !confirmDeploy || !repo.trim() || project.files.length === 0
          }
          onClick={deploy}
        >
          <Icon name="upload" size={15} /> Commit files
        </Button>
        <div className="tiny">
          Cloudflare deployment itself needs your account credentials; this
          studio does not hold them. Use <code>wrangler deploy</code> from the
          repository or connect a deployment pipeline.
        </div>
      </Card>

      <div className="row between" style={{ marginTop: 16 }}>
        <div className="tiny">Created {formatRelative(project.createdAt)}</div>
        <Button variant="danger" size="small" onClick={remove}>
          <Icon name="trash" size={13} /> Delete project
        </Button>
      </div>

      <Sheet
        open={Boolean(selectedFile)}
        title={selectedFile?.path ?? "File"}
        onClose={() => setViewFile(null)}
      >
        {selectedFile ? (
          <div className="stack">
            <div className="row between">
              <span className="tiny">
                Updated {formatRelative(selectedFile.updatedAt)}
              </span>
              <CopyButton value={selectedFile.content} />
            </div>
            <pre className="code-view" style={{ maxHeight: 480 }}>
              {selectedFile.content}
            </pre>
          </div>
        ) : null}
      </Sheet>
    </Page>
  );
}
