import { useState } from "react";
import type { Bootstrap, GitHubStatus, ProviderView } from "../../shared";
import { api, errorMessage, useResource } from "../api";
import { useStudio } from "../studio";
import type { Navigate } from "../types";
import {
  Badge,
  Button,
  Card,
  ErrorNote,
  Field,
  Icon,
  InfoNote,
  KV,
  Page,
  SectionHeader,
  Sheet,
  toast,
  useApp
} from "../ui-bits";

export function SettingsScreen({
  bootstrap,
  refresh,
  navigate
}: {
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  navigate: Navigate;
}) {
  const { signOut } = useApp();
  const studio = useStudio();
  const github = useResource<GitHubStatus>("/api/github/status");
  const [ghToken, setGhToken] = useState("");
  const [ghBusy, setGhBusy] = useState(false);
  const [ghError, setGhError] = useState("");
  const [editing, setEditing] = useState<ProviderView | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [modelName, setModelName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [agentModel, setAgentModel] = useState(
    () => studio.state.model || bootstrap.assistantModel
  );

  const openProvider = (provider: ProviderView) => {
    setEditing(provider);
    setApiKey("");
    setBaseUrl(provider.baseUrl);
    setModelName(provider.model);
    setError("");
  };

  const saveProvider = async () => {
    if (!editing || !apiKey.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/providers/${editing.id}`, {
        method: "PUT",
        body: JSON.stringify({
          apiKey: apiKey.trim(),
          baseUrl: baseUrl.trim(),
          model: modelName.trim()
        })
      });
      setEditing(null);
      setApiKey("");
      await refresh();
      toast(`${editing.name} configured.`, "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const removeProvider = async (provider: ProviderView) => {
    if (!window.confirm(`Remove the stored ${provider.name} key?`)) return;
    try {
      await api(`/api/providers/${provider.id}`, { method: "DELETE" });
      setEditing(null);
      await refresh();
      toast("Key removed.", "success");
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  const saveGithub = async () => {
    if (!ghToken.trim() || ghBusy) return;
    setGhBusy(true);
    setGhError("");
    try {
      await api("/api/github/token", {
        method: "POST",
        body: JSON.stringify({ token: ghToken.trim() })
      });
      setGhToken("");
      await github.reload();
      await refresh();
      toast("GitHub token verified and stored encrypted.", "success");
    } catch (caught) {
      setGhError(errorMessage(caught));
    } finally {
      setGhBusy(false);
    }
  };

  const updateAgentModel = async (value: string) => {
    setAgentModel(value);
    try {
      await studio.call("setModel", [value]);
      toast("Agent model updated.", "success");
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  return (
    <Page
      title="Settings"
      subtitle="Providers, access and capabilities"
      onBack={() => navigate("home")}
    >
      <SectionHeader title="Assistant & agents" icon="sparkle" />
      <Card className="pad stack">
        <Field label="Default agent model">
          <select
            className="select"
            value={agentModel}
            onChange={(event) => void updateAgentModel(event.target.value)}
          >
            {bootstrap.models.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label} {entry.free ? "· free" : ""}
              </option>
            ))}
          </select>
        </Field>
        <div className="tiny">
          The assistant's per-conversation model is chosen inside the chat.
          Agents, research, the builder and evaluations use this model by
          default.
        </div>
        <KV label="Assistant default" value={bootstrap.assistantModel} />
        <KV
          label="Connected models"
          value={`${bootstrap.models.length} available`}
        />
      </Card>

      <SectionHeader title="Model & search providers" icon="key" />
      <div className="stack">
        {bootstrap.providers.map((provider) => (
          <Card key={provider.id} className="pad">
            <div className="row between">
              <div className="row" style={{ gap: 10, minWidth: 0 }}>
                <Icon
                  name={provider.kind === "search" ? "search" : "sparkle"}
                  size={18}
                  style={{
                    color: provider.configured ? "var(--green)" : "var(--muted)"
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    {provider.name}
                  </div>
                  <div className="tiny">
                    {provider.configured
                      ? provider.model || provider.hint || "configured"
                      : "not configured"}
                  </div>
                </div>
              </div>
              <Badge tone={provider.configured ? "ok" : "warn"}>
                {provider.configured ? "ready" : "off"}
              </Badge>
            </div>
            {provider.kind === "workers-ai" ? (
              <div className="tiny" style={{ marginTop: 8 }}>
                {provider.detail}
              </div>
            ) : (
              <div className="btn-row" style={{ marginTop: 10 }}>
                <Button size="small" onClick={() => openProvider(provider)}>
                  <Icon name="key" size={13} />
                  {provider.configured ? "Replace key" : "Add key"}
                </Button>
                {provider.configured ? (
                  <Button
                    size="small"
                    variant="danger"
                    onClick={() => void removeProvider(provider)}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            )}
          </Card>
        ))}
      </div>

      <SectionHeader title="GitHub" icon="github" />
      <Card className="pad stack">
        <div className="row between">
          <div className="tiny">
            {github.data?.configured
              ? github.data.error || `Connected as ${github.data.login}`
              : "No token stored."}
          </div>
          <Badge
            tone={github.data?.configured && !github.data.error ? "ok" : "warn"}
          >
            {github.data?.configured ? "configured" : "off"}
          </Badge>
        </div>
        <Field label="Fine-grained personal access token">
          <input
            className="input"
            type="password"
            autoComplete="off"
            value={ghToken}
            onChange={(event) => setGhToken(event.target.value)}
            placeholder="github_pat_…"
          />
        </Field>
        {ghError ? <ErrorNote>{ghError}</ErrorNote> : null}
        <Button variant="primary" block loading={ghBusy} onClick={saveGithub}>
          <Icon name="lock" size={14} /> Verify and store token
        </Button>
        <div className="tiny">
          Store the token here or in the Workspace. It is verified against
          GitHub, encrypted with AES-GCM, and never sent back to the browser.
        </div>
      </Card>

      <SectionHeader title="Capabilities" icon="shield" />
      <Card className="pad">
        {bootstrap.capabilities.map((capability) => (
          <div key={capability.id} className="list-row">
            <Icon
              name={capability.available ? "check" : "alert"}
              size={16}
              style={{
                color: capability.available ? "var(--green)" : "var(--amber)",
                marginTop: 2
              }}
            />
            <div className="grow">
              <div style={{ fontSize: 12.5, fontWeight: 650 }}>
                {capability.label}
              </div>
              <div className="tiny">{capability.detail}</div>
            </div>
          </div>
        ))}
      </Card>

      <SectionHeader title="Install as an app" icon="download" />
      <Card className="pad stack">
        <InfoNote>
          iOS Safari: tap Share → Add to Home Screen. The studio then launches
          standalone with safe-area support and an offline fallback. Android
          Chrome: menu → Install app.
        </InfoNote>
        <KV label="Offline" value="Shell + status screen" />
        <KV label="Service worker" value="Production builds only" />
      </Card>

      <SectionHeader title="Account" icon="user" />
      <Card className="pad stack">
        <KV label="Session" value="Signed in as studio owner" />
        <KV label="Passcode" value="Server-side secret (hashed comparison)" />
        <Button variant="danger" block onClick={() => void signOut()}>
          <Icon name="logout" size={15} /> Sign out
        </Button>
        <div className="tiny">
          To rotate the passcode, run{" "}
          <code>wrangler secret put APP_PASSCODE</code> again. Existing sessions
          stay valid until they expire; rotating <code>SESSION_SECRET</code>{" "}
          invalidates all of them.
        </div>
      </Card>

      <div className="tiny" style={{ marginTop: 18, textAlign: "center" }}>
        TJ Autonomous AI Studio · Cloudflare Agents SDK · Workers AI · D1 · R2
      </div>

      <Sheet
        open={Boolean(editing)}
        title={editing ? `Configure ${editing.name}` : "Provider"}
        onClose={() => setEditing(null)}
      >
        <div className="stack">
          <Field label="API key">
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="sk-…"
            />
          </Field>
          {editing?.id === "custom" ? (
            <Field label="Base URL (https)">
              <input
                className="input"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder="https://api.example.com/v1"
              />
            </Field>
          ) : null}
          {editing && editing.kind !== "search" ? (
            <Field label="Default model">
              <input
                className="input"
                value={modelName}
                onChange={(event) => setModelName(event.target.value)}
                placeholder="gpt-4.1-mini"
              />
            </Field>
          ) : null}
          <ErrorNote>{error}</ErrorNote>
          <Button variant="primary" block loading={busy} onClick={saveProvider}>
            Save encrypted key
          </Button>
          <div className="tiny">
            Keys are encrypted at rest with a key derived from this deployment's
            secret, then only used server-side.
          </div>
        </div>
      </Sheet>
    </Page>
  );
}
