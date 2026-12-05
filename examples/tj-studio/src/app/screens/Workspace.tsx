import { useEffect, useState } from "react";
import type {
  Bootstrap,
  GitHubEntry,
  GitHubFile,
  GitHubRepo,
  GitHubStatus
} from "../../shared";
import { api, errorMessage, formatRelative } from "../api";
import { useStudio } from "../studio";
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
  InfoNote,
  Page,
  SectionHeader,
  WarnNote,
  toast
} from "../ui-bits";

type Tab = "repos" | "files" | "issues" | "run";

export function WorkspaceScreen({
  bootstrap,
  refresh,
  navigate,
  initialTab
}: {
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  navigate: Navigate;
  initialTab: Tab;
}) {
  const studio = useStudio();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [repos, setRepos] = useState<GitHubRepo[]>([]);
  const [repo, setRepo] = useState("");
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<GitHubEntry[]>([]);
  const [file, setFile] = useState<GitHubFile | null>(null);
  const [fileDraft, setFileDraft] = useState("");
  const [commitMessage, setCommitMessage] = useState("");
  const [confirmCommit, setConfirmCommit] = useState(false);
  const [issues, setIssues] = useState<
    { number: number; title: string; state: string; url: string }[]
  >([]);
  const [branchName, setBranchName] = useState("");
  const [baseBranch, setBaseBranch] = useState("main");
  const [prTitle, setPrTitle] = useState("");
  const [testInstruction, setTestInstruction] = useState(
    "Run the project's test suite and report every failure."
  );

  const execution = bootstrap.capabilities.find(
    (capability) => capability.id === "execution"
  );

  const loadStatus = async () => {
    try {
      const result = await api<GitHubStatus>("/api/github/status");
      setStatus(result);
      if (result.configured && !result.error) {
        const repoList = await api<{ repos: GitHubRepo[] }>(
          "/api/github/repos"
        );
        setRepos(repoList.repos);
        if (!repo && repoList.repos[0]) {
          setRepo(repoList.repos[0].fullName);
          setBaseBranch(repoList.repos[0].defaultBranch);
        }
      }
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  useEffect(() => {
    void loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    if (!token.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/github/token", {
        method: "POST",
        body: JSON.stringify({ token: token.trim() })
      });
      setToken("");
      toast("GitHub connected. Token is encrypted at rest.", "success");
      await loadStatus();
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const loadContents = async (targetRepo: string, targetPath: string) => {
    setError("");
    try {
      const result = await api<{ entries: GitHubEntry[] }>(
        `/api/github/contents?repo=${encodeURIComponent(targetRepo)}&path=${encodeURIComponent(targetPath)}`
      );
      setEntries(result.entries);
      setPath(targetPath);
      setRepo(targetRepo);
      setFile(null);
      setTab("files");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const openFile = async (targetRepo: string, targetPath: string) => {
    setError("");
    try {
      const result = await api<{ file: GitHubFile }>(
        `/api/github/file?repo=${encodeURIComponent(targetRepo)}&path=${encodeURIComponent(targetPath)}`
      );
      setFile(result.file);
      setFileDraft(result.file.content);
      setPath(targetPath);
      setTab("files");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const commit = async () => {
    if (!file || !confirmCommit || !commitMessage.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ commit: string; url: string }>(
        "/api/github/commit",
        {
          method: "POST",
          body: JSON.stringify({
            repo,
            path: file.path,
            content: fileDraft,
            message: commitMessage,
            confirm: true
          })
        }
      );
      toast(`Commit ${result.commit.slice(0, 7)} created.`, "success");
      setConfirmCommit(false);
      setCommitMessage("");
      await loadStatus();
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const loadIssues = async () => {
    if (!repo) return;
    try {
      const result = await api<{
        issues: { number: number; title: string; state: string; url: string }[];
      }>(`/api/github/issues?repo=${encodeURIComponent(repo)}`);
      setIssues(result.issues);
      setTab("issues");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const createBranch = async () => {
    if (!branchName.trim() || !repo || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/github/branch", {
        method: "POST",
        body: JSON.stringify({
          repo,
          from: baseBranch,
          name: branchName.trim(),
          confirm: true
        })
      });
      toast(`Branch ${branchName} created.`, "success");
      setBranchName("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const openPull = async () => {
    if (!repo || !prTitle.trim() || !branchName.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ number: number; url: string }>(
        "/api/github/pull",
        {
          method: "POST",
          body: JSON.stringify({
            repo,
            head: branchName.trim(),
            base: baseBranch,
            title: prTitle.trim(),
            body: "Opened from TJ Autonomous AI Studio.",
            confirm: true
          })
        }
      );
      toast(`Pull request #${result.number} opened.`, "success");
      setPrTitle("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const runTests = async () => {
    if (!testInstruction.trim()) return;
    try {
      await studio.call("createTask", [
        {
          agent: "testing",
          instruction: `${testInstruction}\n\nRepository: ${repo || "not selected"}`,
          title: "Run tests"
        }
      ]);
      toast("Testing agent queued.", "success");
      navigate("agents");
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  return (
    <Page
      title="Code Workspace"
      subtitle={repo || "GitHub-authorized engineering"}
      onBack={() => navigate("home")}
      right={
        status ? (
          <Badge tone={status.configured && !status.error ? "ok" : "warn"}>
            {status.configured && !status.error
              ? status.login || "Connected"
              : "Not connected"}
          </Badge>
        ) : null
      }
    >
      <div className="tabbar" style={{ marginBottom: 12 }}>
        {(
          [
            ["repos", "Repos"],
            ["files", "Files"],
            ["issues", "Issues"],
            ["run", "Run"]
          ] as [Tab, string][]
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`tab ${tab === value ? "active" : ""}`}
            onClick={() => {
              setTab(value);
              if (value === "issues") void loadIssues();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {status?.error ? <ErrorNote>{status.error}</ErrorNote> : null}

      {!status?.configured ? (
        <Card className="pad stack">
          <div className="row" style={{ gap: 9 }}>
            <Icon name="github" size={20} />
            <div className="title-md">Connect GitHub</div>
          </div>
          <div className="muted">
            Create a fine-grained token with <strong>Contents</strong>,{" "}
            <strong>Issues</strong> and <strong>Pull requests</strong>{" "}
            read/write on the repositories you want to manage. The token is
            verified, encrypted and stored server-side; it is never returned to
            this browser.
          </div>
          <Field label="Fine-grained personal access token">
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="github_pat_…"
            />
          </Field>
          <Button variant="primary" block loading={busy} onClick={connect}>
            <Icon name="lock" size={14} /> Verify and store token
          </Button>
        </Card>
      ) : (
        <>
          {tab === "repos" ? (
            <div className="stack">
              {repos.length === 0 ? (
                <Card>
                  <Empty
                    icon="github"
                    title="No repositories returned"
                    detail="The token may not have repository access, or the account has none."
                  />
                </Card>
              ) : (
                repos.map((entry) => (
                  <button
                    key={entry.fullName}
                    type="button"
                    className="project-row"
                    onClick={() => void loadContents(entry.fullName, "")}
                  >
                    <span className="thumb" style={{ width: 36, height: 36 }}>
                      <span
                        style={{
                          height: "100%",
                          display: "grid",
                          placeItems: "center",
                          color: "var(--violet)"
                        }}
                      >
                        <Icon name="github" size={18} />
                      </span>
                    </span>
                    <span className="grow">
                      <span style={{ fontSize: 13, fontWeight: 700 }}>
                        {entry.fullName}
                      </span>
                      <span className="tiny" style={{ display: "block" }}>
                        {entry.private ? "private" : "public"} ·{" "}
                        {entry.defaultBranch} · updated{" "}
                        {formatRelative(new Date(entry.updatedAt).getTime())}
                      </span>
                    </span>
                    <Icon name="chevron" size={15} />
                  </button>
                ))
              )}
              <Button variant="ghost" block onClick={() => void loadStatus()}>
                <Icon name="refresh" size={14} /> Refresh repositories
              </Button>
            </div>
          ) : null}

          {tab === "files" ? (
            <div className="stack">
              <Card className="pad">
                <div className="row between">
                  <div style={{ minWidth: 0 }}>
                    <div className="tiny">{repo || "choose a repository"}</div>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 650,
                        wordBreak: "break-all"
                      }}
                    >
                      /{path}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    {path ? (
                      <button
                        type="button"
                        className="mini-btn"
                        aria-label="Up one level"
                        onClick={() =>
                          void loadContents(
                            repo,
                            path.split("/").slice(0, -1).join("/")
                          )
                        }
                      >
                        <Icon name="back" size={15} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="mini-btn"
                      aria-label="Refresh directory"
                      onClick={() => void loadContents(repo, path)}
                    >
                      <Icon name="refresh" size={15} />
                    </button>
                  </div>
                </div>
              </Card>

              {file ? (
                <Card className="pad stack">
                  <div className="row between">
                    <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                      {file.path}
                    </div>
                    <CopyButton value={fileDraft} />
                  </div>
                  {file.truncated ? (
                    <InfoNote>
                      This file is large; only the first 400,000 bytes were
                      loaded. Committing the truncated text would destroy the
                      rest, so edit it elsewhere.
                    </InfoNote>
                  ) : null}
                  <textarea
                    className="textarea"
                    style={{
                      minHeight: 240,
                      fontFamily: "monospace",
                      fontSize: 12
                    }}
                    value={fileDraft}
                    onChange={(event) => setFileDraft(event.target.value)}
                    spellCheck={false}
                  />
                  <Field label="Commit message">
                    <input
                      className="input"
                      value={commitMessage}
                      onChange={(event) => setCommitMessage(event.target.value)}
                      placeholder={`Update ${file.path}`}
                    />
                  </Field>
                  <label className="row" style={{ gap: 8, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={confirmCommit}
                      onChange={(event) =>
                        setConfirmCommit(event.target.checked)
                      }
                    />
                    I authorize committing to {repo}.
                  </label>
                  <Button
                    variant="gold"
                    block
                    loading={busy}
                    disabled={
                      !confirmCommit ||
                      !commitMessage.trim() ||
                      fileDraft === file.content ||
                      file.truncated
                    }
                    onClick={commit}
                  >
                    <Icon name="upload" size={15} /> Commit change
                  </Button>
                </Card>
              ) : (
                <div className="stack">
                  {entries.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      className="project-row"
                      onClick={() =>
                        entry.type === "dir"
                          ? void loadContents(repo, entry.path)
                          : void openFile(repo, entry.path)
                      }
                    >
                      <span
                        style={{
                          color:
                            entry.type === "dir" ? "var(--gold)" : "var(--cyan)"
                        }}
                      >
                        <Icon
                          name={entry.type === "dir" ? "folder" : "file"}
                          size={18}
                        />
                      </span>
                      <span className="grow">
                        <span style={{ fontSize: 12.5 }}>{entry.name}</span>
                        {entry.type === "file" ? (
                          <span className="tiny" style={{ display: "block" }}>
                            {entry.size} bytes
                          </span>
                        ) : null}
                      </span>
                      <Icon name="chevron" size={14} />
                    </button>
                  ))}
                </div>
              )}

              <SectionHeader title="Branches & pull requests" icon="branch" />
              <Card className="pad stack">
                <div className="row" style={{ gap: 8 }}>
                  <Field label="Base branch">
                    <input
                      className="input"
                      value={baseBranch}
                      onChange={(event) => setBaseBranch(event.target.value)}
                    />
                  </Field>
                  <Field label="New branch">
                    <input
                      className="input"
                      value={branchName}
                      onChange={(event) => setBranchName(event.target.value)}
                      placeholder="tj/feature"
                    />
                  </Field>
                </div>
                <Button
                  size="small"
                  loading={busy}
                  disabled={!branchName.trim()}
                  onClick={createBranch}
                >
                  <Icon name="branch" size={13} /> Create branch
                </Button>
                <Field label="Pull request title">
                  <input
                    className="input"
                    value={prTitle}
                    onChange={(event) => setPrTitle(event.target.value)}
                    placeholder="Add generated landing page"
                  />
                </Field>
                <Button
                  size="small"
                  loading={busy}
                  disabled={!prTitle.trim() || !branchName.trim()}
                  onClick={openPull}
                >
                  <Icon name="github" size={13} /> Open pull request
                </Button>
                <WarnNote>
                  Branch and pull-request actions write to the repository and
                  require the confirmations you provide above.
                </WarnNote>
              </Card>
            </div>
          ) : null}

          {tab === "issues" ? (
            <div className="stack">
              {issues.length === 0 ? (
                <Card>
                  <Empty
                    icon="github"
                    title="No open issues"
                    detail={
                      repo
                        ? `Nothing open in ${repo}.`
                        : "Choose a repository first."
                    }
                  />
                </Card>
              ) : (
                issues.map((issue) => (
                  <a
                    key={issue.number}
                    href={issue.url}
                    target="_blank"
                    rel="noreferrer"
                    className="project-row"
                    style={{ textDecoration: "none", color: "inherit" }}
                  >
                    <Badge tone="info">#{issue.number}</Badge>
                    <span className="grow" style={{ fontSize: 12.5 }}>
                      {issue.title}
                    </span>
                    <Icon name="external" size={14} />
                  </a>
                ))
              )}
              <Button variant="ghost" block onClick={() => void loadIssues()}>
                <Icon name="refresh" size={14} /> Refresh issues
              </Button>
            </div>
          ) : null}

          {tab === "run" ? (
            <Card className="pad stack">
              <div className="row between">
                <div className="section-title">
                  <Icon name="terminal" size={16} /> Execution backend
                </div>
                <Badge tone={execution?.available ? "ok" : "warn"}>
                  {execution?.available ? "Configured" : "Not configured"}
                </Badge>
              </div>
              <div className="muted">{execution?.detail}</div>
              <Field label="Testing agent instruction">
                <textarea
                  className="textarea"
                  value={testInstruction}
                  onChange={(event) => setTestInstruction(event.target.value)}
                />
              </Field>
              <Button variant="primary" onClick={runTests}>
                <Icon name="play" size={14} filled /> Queue testing agent
              </Button>
              <InfoNote>
                Workers cannot run Docker or arbitrary code. Set{" "}
                <code>EXEC_ENDPOINT</code> (an OpenHands-compatible runner) and{" "}
                <code>EXEC_TOKEN</code> to let the Testing agent send real runs.
                Until then it refuses to claim tests passed.
              </InfoNote>
            </Card>
          ) : null}
        </>
      )}
    </Page>
  );
}
