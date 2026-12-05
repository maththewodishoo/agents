import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode
} from "react";
import type { Bootstrap } from "../shared";
import { api, errorMessage } from "./api";
import { useStudio } from "./studio";
import { EMPTY_BOOTSTRAP, type Navigate, type Route } from "./types";
import { AppContext, Icon, Toaster, toast } from "./ui";
import { HomeScreen } from "./screens/Home";
import { AgentsScreen } from "./screens/Agents";
import { AssistantScreen } from "./screens/Assistant";
import { BuildScreen } from "./screens/Build";
import { WorkspaceScreen } from "./screens/Workspace";
import { ActivityScreen } from "./screens/Activity";
import { MediaScreen } from "./screens/Media";
import { ResearchScreen } from "./screens/Research";
import { MemoryScreen } from "./screens/Memory";
import { SettingsScreen } from "./screens/Settings";
import { HarnessScreen } from "./screens/Harness";
import { AutomationsScreen } from "./screens/Automations";

const TITLES: Record<Route, string> = {
  home: "Home",
  agents: "Agents",
  create: "Create",
  workspace: "Workspace",
  activity: "Activity",
  assistant: "Assistant",
  media: "Media Studio",
  research: "Research",
  github: "GitHub",
  memory: "Memory",
  settings: "Settings",
  harness: "Evaluation",
  automations: "Automations"
};

function TJLogo({ size = 46 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="laurel"
    >
      <defs>
        <linearGradient id="tjGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffe9a3" />
          <stop offset="55%" stopColor="#f5c542" />
          <stop offset="100%" stopColor="#c98a12" />
        </linearGradient>
      </defs>
      <path
        d="M14 50c-6-8-6-20 0-29M9 45c-4-7-4-16 0-22M50 21c6 9 6 21 0 29M55 23c4 6 4 15 0 22"
        stroke="url(#tjGold)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M19 8h26l-3 22a10 10 0 0 1-20 0L19 8Z"
        fill="rgba(8,12,26,.85)"
        stroke="url(#tjGold)"
        strokeWidth="1.6"
      />
      <path
        d="M23 14h18l-2 15a7 7 0 0 1-14 0l-2-15Z"
        fill="rgba(245,197,66,.08)"
        stroke="url(#tjGold)"
        strokeWidth="1"
      />
      <text
        x="32"
        y="33"
        textAnchor="middle"
        fontFamily="-apple-system, sans-serif"
        fontSize="15"
        fontWeight="800"
        fill="url(#tjGold)"
        letterSpacing="0.5"
      >
        TJ
      </text>
      <path
        d="m24 12 8-7 8 7-3 2-5-4-5 4-3-2Z"
        fill="url(#tjGold)"
        opacity="0.95"
      />
    </svg>
  );
}

const ROUTES: Route[] = [
  "home",
  "agents",
  "create",
  "workspace",
  "activity",
  "assistant",
  "media",
  "research",
  "github",
  "memory",
  "settings",
  "harness",
  "automations"
];

/** PWA shortcuts open /?screen=agents etc. Unknown values fall back to home. */
function routeFromUrl(): Route {
  const screen = new URLSearchParams(window.location.search).get("screen");
  return screen && (ROUTES as string[]).includes(screen)
    ? (screen as Route)
    : "home";
}

export function App() {
  const [authState, setAuthState] = useState<"loading" | "in" | "out">(
    "loading"
  );
  const [configured, setConfigured] = useState(true);
  const [route, setRoute] = useState<Route>(routeFromUrl);
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [bootstrapError, setBootstrapError] = useState("");
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const studio = useStudio();

  const checkAuth = useCallback(async () => {
    try {
      const result = await api<{ configured: boolean; authenticated: boolean }>(
        "/api/auth/status"
      );
      setConfigured(result.configured);
      setAuthState(result.authenticated ? "in" : "out");
    } catch {
      setAuthState("out");
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const result = await api<Bootstrap>("/api/bootstrap");
      setBootstrap(result);
      setBootstrapError("");
    } catch (error) {
      setBootstrapError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- auth bootstrap runs once on mount; state is set after the request resolves
    void checkAuth();
  }, [checkAuth]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- load the studio payload after sign-in; state is set after the request resolves
    if (authState === "in") void refresh();
  }, [authState, refresh]);

  useEffect(() => {
    const handler = () => {
      setAuthState("out");
      setBootstrap(null);
      toast("Your session expired. Sign in again.", "error");
    };
    window.addEventListener("tj:unauthorized", handler);
    return () => window.removeEventListener("tj:unauthorized", handler);
  }, []);

  const navigate: Navigate = (next) => {
    setRoute(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const openProject = (projectId: string) => {
    setSelectedProject(projectId);
    navigate("create");
  };

  const signOut = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setBootstrap(null);
    setAuthState("out");
  }, []);

  if (authState === "loading") {
    return (
      <div className="app-frame">
        <div className="auth-wrap" style={{ alignItems: "center" }}>
          <TJLogo size={64} />
          <div style={{ height: 22 }} />
          <div className="skeleton" style={{ width: 180 }} />
          <div style={{ height: 10 }} />
          <div className="skeleton" style={{ width: 120 }} />
        </div>
      </div>
    );
  }

  if (authState === "out") {
    return (
      <AuthScreen
        configured={configured}
        onSuccess={() => {
          setAuthState("in");
          void refresh();
        }}
      />
    );
  }

  const data: Bootstrap = bootstrap ?? EMPTY_BOOTSTRAP;
  const screens: Record<Route, ReactNode> = {
    home: (
      <HomeScreen
        navigate={navigate}
        bootstrap={data}
        refresh={refresh}
        openProject={openProject}
        studio={studio}
      />
    ),
    agents: (
      <AgentsScreen bootstrap={data} refresh={refresh} navigate={navigate} />
    ),
    create: (
      <BuildScreen
        bootstrap={data}
        refresh={refresh}
        selectedProject={selectedProject}
        setSelectedProject={setSelectedProject}
        navigate={navigate}
      />
    ),
    workspace: (
      <WorkspaceScreen
        bootstrap={data}
        refresh={refresh}
        navigate={navigate}
        initialTab="repos"
      />
    ),
    github: (
      <WorkspaceScreen
        bootstrap={data}
        refresh={refresh}
        navigate={navigate}
        initialTab="repos"
      />
    ),
    activity: (
      <ActivityScreen bootstrap={data} refresh={refresh} navigate={navigate} />
    ),
    assistant: <AssistantScreen bootstrap={data} navigate={navigate} />,
    media: <MediaScreen bootstrap={data} navigate={navigate} />,
    research: <ResearchScreen bootstrap={data} navigate={navigate} />,
    memory: <MemoryScreen navigate={navigate} />,
    harness: <HarnessScreen bootstrap={data} navigate={navigate} />,
    settings: (
      <SettingsScreen bootstrap={data} refresh={refresh} navigate={navigate} />
    ),
    automations: (
      <AutomationsScreen
        bootstrap={data}
        refresh={refresh}
        navigate={navigate}
      />
    )
  };

  return (
    <AppContext.Provider value={{ refresh, signOut }}>
      <div className="app-frame">
        {bootstrap ? (
          screens[route]
        ) : bootstrapError ? (
          <div className="screen">
            <div className="card pad stack">
              <div className="title-md">The studio could not load</div>
              <div className="error-note">{bootstrapError}</div>
              <button
                type="button"
                className="btn primary"
                onClick={() => void refresh()}
              >
                <Icon name="refresh" size={16} /> Retry
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => void signOut()}
              >
                Sign out
              </button>
            </div>
          </div>
        ) : (
          <div className="screen stack">
            <div className="skeleton" style={{ height: 52 }} />
            <div className="skeleton" style={{ height: 120 }} />
            <div className="skeleton" style={{ height: 90 }} />
          </div>
        )}

        <nav className="bottom-nav" aria-label="Primary">
          <div className="nav-inner">
            <NavItem
              label="Home"
              icon="home"
              active={route === "home"}
              onClick={() => navigate("home")}
            />
            <NavItem
              label="Agents"
              icon="bot"
              active={route === "agents"}
              badge={
                studio.tasks.filter((task) => task.status === "running").length
              }
              onClick={() => navigate("agents")}
            />
            <button
              type="button"
              className="nav-create"
              aria-label="Start creating"
              title="Create"
              onClick={() => navigate("create")}
            >
              <Icon name="plus" size={26} strokeWidth={2.4} />
            </button>
            <NavItem
              label="Workspace"
              icon="layers"
              active={route === "workspace" || route === "github"}
              onClick={() => navigate("workspace")}
            />
            <NavItem
              label="Activity"
              icon="chart"
              active={route === "activity"}
              onClick={() => navigate("activity")}
            />
          </div>
        </nav>
        <Toaster />
      </div>
    </AppContext.Provider>
  );
}

function NavItem({
  label,
  icon,
  active,
  onClick,
  badge = 0
}: {
  label: string;
  icon: "home" | "bot" | "layers" | "chart";
  active: boolean;
  onClick: () => void;
  badge?: number;
}) {
  return (
    <button
      type="button"
      className={`nav-item ${active ? "active" : ""}`}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
    >
      <span
        style={{ position: "relative", display: "grid", placeItems: "center" }}
      >
        <Icon name={icon} size={21} />
        {badge > 0 ? (
          <span
            style={{
              position: "absolute",
              top: -4,
              right: -8,
              minWidth: 14,
              height: 14,
              borderRadius: 7,
              background: "#34e39b",
              color: "#04140c",
              fontSize: 8.5,
              fontWeight: 800,
              display: "grid",
              placeItems: "center",
              padding: "0 3px"
            }}
          >
            {badge}
          </span>
        ) : null}
      </span>
      {label}
    </button>
  );
}

function AuthScreen({
  configured,
  onSuccess
}: {
  configured: boolean;
  onSuccess: () => void;
}) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!passcode.trim() || pending) return;
    setPending(true);
    setError("");
    try {
      await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ passcode })
      });
      onSuccess();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="app-frame">
      <div className="auth-wrap">
        <div className="auth-badge">
          <TJLogo size={78} />
        </div>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div className="label" style={{ color: "#8b9cc4" }}>
            Autonomous AI Studio
          </div>
          <h1 className="title-lg" style={{ marginTop: 6 }}>
            TJ <span style={{ color: "var(--gold)" }}>AI STUDIO</span>
          </h1>
          <div className="muted">Your personal AI engineering team.</div>
        </div>

        {configured ? (
          <form className="card pad stack" onSubmit={submit}>
            <div className="row" style={{ gap: 8 }}>
              <Icon name="lock" size={17} />
              <div className="title-md">Owner access</div>
            </div>
            <div className="muted">
              This studio is private. Enter the passcode you set for this
              deployment.
            </div>
            <label className="field">
              <span>Passcode</span>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                inputMode="text"
                value={passcode}
                onChange={(event) => setPasscode(event.target.value)}
                placeholder="••••••••"
              />
            </label>
            {error ? <div className="error-note">{error}</div> : null}
            <button
              type="submit"
              className="btn primary block"
              disabled={pending || !passcode.trim()}
            >
              {pending ? (
                <span className="spinner" />
              ) : (
                <Icon name="shield" size={16} />
              )}
              Unlock studio
            </button>
          </form>
        ) : (
          <div className="card pad stack">
            <div className="row" style={{ gap: 8 }}>
              <Icon name="alert" size={17} />
              <div className="title-md">Passcode not configured</div>
            </div>
            <div className="warn-note">
              This deployment has no passcode, so every API route stays locked.
              Set it once with:
            </div>
            <pre className="code-view">{`wrangler secret put APP_PASSCODE\nwrangler secret put SESSION_SECRET`}</pre>
            <div className="muted">
              Then reload this page. Locally, add them to `.dev.vars`. No secret
              is ever sent to the browser.
            </div>
          </div>
        )}

        <div className="tiny" style={{ textAlign: "center", marginTop: 18 }}>
          {TITLES.home} · Build · Create · Automate
        </div>
      </div>
    </div>
  );
}
