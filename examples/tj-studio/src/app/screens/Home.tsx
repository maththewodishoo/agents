import type { CSSProperties } from "react";
import type { AgentDefinitionView, AgentId, Bootstrap } from "../../shared";
import type { Navigate } from "../types";
import type { useStudio } from "../studio";
import {
  Badge,
  BellButton,
  Card,
  Icon,
  SectionHeader,
  TJLogo
} from "../ui-bits";
import { formatRelative, statusTone } from "../api";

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

const FEATURES: {
  name: string;
  desc: string;
  icon: Parameters<typeof Icon>[0]["name"];
  route: Parameters<Navigate>[0];
  accent: string;
}[] = [
  {
    name: "AI Assistant",
    desc: "Chat · Create",
    icon: "chat",
    route: "assistant",
    accent: "#38bdf8"
  },
  {
    name: "AI Agents",
    desc: "10 specialists",
    icon: "bot",
    route: "agents",
    accent: "#a78bfa"
  },
  {
    name: "Build Websites",
    desc: "Web · Apps",
    icon: "code",
    route: "create",
    accent: "#34e39b"
  },
  {
    name: "Code Workspace",
    desc: "Read · Edit",
    icon: "terminal",
    route: "workspace",
    accent: "#f5c542"
  },
  {
    name: "GitHub Manager",
    desc: "Repos · PRs",
    icon: "github",
    route: "github",
    accent: "#c084fc"
  },
  {
    name: "Research",
    desc: "Sources · Reports",
    icon: "search",
    route: "research",
    accent: "#fbbf24"
  },
  {
    name: "Media Studio",
    desc: "Image · Voice",
    icon: "play",
    route: "media",
    accent: "#34e39b"
  },
  {
    name: "Automation",
    desc: "Schedules",
    icon: "settings",
    route: "automations",
    accent: "#22d3ee"
  }
];

function accentStyle(color: string): CSSProperties {
  return {
    "--accent": color,
    "--accent-soft": `${color}1f`,
    "--accent-line": `${color}55`,
    "--accent-glow": `${color}88`
  } as CSSProperties;
}

export function HomeScreen({
  navigate,
  bootstrap,
  refresh,
  openProject,
  studio
}: {
  navigate: Navigate;
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  openProject: (projectId: string) => void;
  studio: ReturnType<typeof useStudio>;
}) {
  const running = studio.tasks.filter(
    (task) => task.status === "running" || task.status === "waiting_approval"
  );
  const aiReady = bootstrap.capabilities.find(
    (capability) => capability.id === "workers-ai"
  )?.available;
  const activeProjects = bootstrap.projects.filter(
    (project) => project.status !== "deployed"
  ).length;

  const agentState = (agent: AgentDefinitionView) => {
    const task = running.find((entry) => entry.agent === agent.id);
    if (task) return { label: "Working", on: true };
    return { label: "Ready", on: false };
  };

  return (
    <div className="screen">
      <header className="top-bar">
        <div className="brand">
          <TJLogo />
          <div>
            <div className="brand-name">
              TJ Autonomous <span>AI Studio</span>
            </div>
            <div className="brand-tag">Your Personal AI Engineering Team</div>
          </div>
        </div>
        <div className="top-actions">
          <BellButton
            count={running.length}
            onClick={() => navigate("activity")}
          />
          <button
            type="button"
            className="icon-btn"
            aria-label="Settings"
            onClick={() => navigate("settings")}
          >
            <Icon name="settings" size={17} />
          </button>
          <button
            type="button"
            className="avatar"
            aria-label="Open settings"
            onClick={() => navigate("settings")}
          >
            TJ
          </button>
        </div>
      </header>

      <div
        className="metrics"
        style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
      >
        <div className="metric">
          <Icon name="bot" size={24} style={{ color: "#c084fc" }} />
          <div>
            <div className="metric-value">{bootstrap.stats.models}</div>
            <div className="metric-label">AI Models</div>
          </div>
        </div>
        <div className="metric">
          <Icon name="folder" size={22} style={{ color: "var(--gold)" }} />
          <div>
            <div className="metric-value">{bootstrap.stats.projects}</div>
            <div className="metric-label">Projects</div>
          </div>
        </div>
        <div className="metric">
          <Icon name="zap" size={22} style={{ color: "var(--green)" }} />
          <div>
            <div className="metric-value">
              {running.length > 0
                ? `${running.length}/${bootstrap.stats.agents}`
                : bootstrap.stats.agents}
            </div>
            <div className="metric-label">
              {running.length > 0 ? "Agents busy" : "Agents ready"}
            </div>
          </div>
        </div>
      </div>

      <section className="hero">
        <img
          className="hero-robot"
          src="/icons/hero-robot.jpg"
          alt=""
          aria-hidden="true"
          loading="eager"
        />
        <div className="hero-content">
          <h1 className="hero-title">
            Build · Create · Automate
            <span>Smarter. Faster. For real.</span>
          </h1>
          <p className="hero-sub">
            {aiReady
              ? `${bootstrap.stats.completedTasks} verified task${bootstrap.stats.completedTasks === 1 ? "" : "s"} completed on this deployment.`
              : "Workers AI is unavailable in this runtime — configure it to run real tasks."}
          </p>
          <button
            type="button"
            className="hero-cta"
            onClick={() => navigate("create")}
          >
            <Icon name="sparkle" size={15} />
            Start New Project
            <Icon name="arrow" size={15} />
          </button>
        </div>
        <svg className="hero-orb" viewBox="0 0 160 160" aria-hidden="true">
          <defs>
            <radialGradient id="core" cx="40%" cy="35%" r="70%">
              <stop offset="0%" stopColor="#d8f6ff" />
              <stop offset="35%" stopColor="#3ee8ff" />
              <stop offset="100%" stopColor="#4c1d95" />
            </radialGradient>
            <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#3ee8ff" />
              <stop offset="100%" stopColor="#a855f7" />
            </linearGradient>
          </defs>
          <circle cx="80" cy="80" r="46" fill="url(#core)" opacity="0.95" />
          <circle
            cx="80"
            cy="80"
            r="46"
            fill="none"
            stroke="url(#ring)"
            strokeWidth="1.4"
            opacity="0.8"
          />
          <ellipse
            cx="80"
            cy="80"
            rx="70"
            ry="26"
            fill="none"
            stroke="url(#ring)"
            strokeWidth="1.6"
            opacity="0.75"
            transform="rotate(-18 80 80)"
          />
          <ellipse
            cx="80"
            cy="80"
            rx="60"
            ry="20"
            fill="none"
            stroke="#3ee8ff"
            strokeWidth="1"
            opacity="0.45"
            transform="rotate(28 80 80)"
          />
          <circle cx="126" cy="60" r="3" fill="#ffe9a3" />
          <circle cx="44" cy="108" r="2" fill="#3ee8ff" />
          <circle cx="112" cy="122" r="2.5" fill="#c084fc" />
          <circle cx="58" cy="34" r="1.8" fill="#fff" opacity="0.8" />
        </svg>
      </section>

      <div className="feature-grid">
        {FEATURES.map((feature) => (
          <button
            key={feature.name}
            type="button"
            className="feature"
            style={accentStyle(feature.accent)}
            onClick={() => navigate(feature.route)}
          >
            <span className="feature-icon">
              <Icon name={feature.icon} size={20} />
            </span>
            <span className="name">{feature.name}</span>
            <span className="desc">
              {feature.desc}
              <span className="go">
                <Icon name="arrow" size={11} />
              </span>
            </span>
          </button>
        ))}
      </div>

      <div className="orb-card">
        <div className="orb">AI</div>
        <div className="grow">
          <div className="title-md">Welcome back, TJ</div>
          <div className="muted" style={{ marginTop: 3 }}>
            {aiReady
              ? "Models, agents and media are wired to Workers AI. Requests fail honestly if the runtime cannot reach it."
              : "Connect Workers AI to unlock assistant and agent runs."}
          </div>
          <div
            className="status-line"
            style={{ color: aiReady ? "var(--green)" : "var(--amber)" }}
          >
            <span className="pulse-dot" />
            {aiReady ? "Workers AI binding present" : "AI binding missing"}
          </div>
        </div>
        <button
          type="button"
          className="btn primary small"
          onClick={() => navigate("assistant")}
        >
          Open Chat
        </button>
      </div>

      <Card className="pad" style={{ marginTop: 16 }}>
        <div className="row between">
          <div className="section-title">
            <Icon name="bot" size={16} /> Your AI Agents
          </div>
          <button
            type="button"
            className="section-action"
            onClick={() => navigate("agents")}
          >
            Manage all <Icon name="chevron" size={13} />
          </button>
        </div>
        <div className="agent-rail">
          {bootstrap.agents.slice(0, 6).map((agent) => {
            const state = agentState(agent);
            return (
              <button
                key={agent.id}
                type="button"
                className="agent-chip"
                style={{ ["--accent" as string]: AGENT_ACCENTS[agent.id] }}
                onClick={() => navigate("agents")}
              >
                <span className="agent-ring">
                  <Icon name={AGENT_ICONS[agent.id]} size={22} />
                </span>
                <div className="agent-name">
                  {agent.name.replace(" Agent", "").replace("Software ", "")}
                </div>
                <div className={`agent-state ${state.on ? "on" : ""}`}>
                  <span
                    style={{
                      width: 4,
                      height: 4,
                      borderRadius: 2,
                      background: "currentColor"
                    }}
                  />
                  {state.label}
                </div>
              </button>
            );
          })}
        </div>
        <div className="tiny" style={{ marginTop: 8 }}>
          Status reflects real Durable Object state. No simulated agents.
        </div>
      </Card>

      <SectionHeader
        title="Recent projects"
        icon="folder"
        action="View all"
        onAction={() => navigate("create")}
      />
      {bootstrap.projects.length === 0 ? (
        <Card className="pad">
          <div className="row between">
            <div>
              <div className="title-md">No projects yet</div>
              <div className="muted">
                Describe an app and the builder will write it.
              </div>
            </div>
            <button
              type="button"
              className="btn primary small"
              onClick={() => navigate("create")}
            >
              <Icon name="plus" size={14} /> New
            </button>
          </div>
        </Card>
      ) : (
        <div className="stack">
          {bootstrap.projects.slice(0, 3).map((project) => (
            <button
              key={project.id}
              type="button"
              className="project-row"
              onClick={() => openProject(project.id)}
            >
              <span className="thumb" />
              <span className="grow">
                <span className="row between">
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                    {project.name}
                  </span>
                  <Badge tone={statusTone(project.status)}>
                    {project.status}
                  </Badge>
                </span>
                <span
                  className="muted"
                  style={{ display: "block", marginTop: 3 }}
                >
                  Updated {formatRelative(project.updatedAt)} ·{" "}
                  {project.files.length} file
                  {project.files.length === 1 ? "" : "s"}
                </span>
              </span>
              <span
                className="icon-btn"
                style={{
                  borderColor: "rgba(245,197,66,.5)",
                  color: "var(--gold)"
                }}
              >
                <Icon name="play" size={13} filled />
              </span>
            </button>
          ))}
        </div>
      )}

      <SectionHeader
        title="Live activity"
        icon="pulse"
        action="See all"
        onAction={() => navigate("activity")}
      />
      <Card className="pad">
        {bootstrap.activity.length === 0 ? (
          <div className="muted">
            No activity recorded yet. Every agent run, project and commit is
            logged here from the database.
          </div>
        ) : (
          bootstrap.activity.slice(0, 5).map((item) => (
            <div key={item.id} className="list-row">
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  marginTop: 6,
                  flex: "none",
                  background:
                    item.status === "success"
                      ? "var(--green)"
                      : item.status === "error"
                        ? "var(--red)"
                        : "var(--cyan)"
                }}
              />
              <div className="grow">
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                  {item.title}
                </div>
                <div className="tiny">
                  {item.kind} · {formatRelative(item.createdAt)}
                  {item.detail ? ` · ${item.detail.slice(0, 70)}` : ""}
                </div>
              </div>
            </div>
          ))
        )}
      </Card>

      <div className="row between" style={{ marginTop: 16 }}>
        <div className="tiny">
          {activeProjects} active project{activeProjects === 1 ? "" : "s"} ·{" "}
          {bootstrap.memoryCount} memories · {bootstrap.stats.completedTasks}{" "}
          tasks done
        </div>
        <button
          type="button"
          className="section-action"
          onClick={() => void refresh()}
        >
          <Icon name="refresh" size={13} /> Sync
        </button>
      </div>
    </div>
  );
}
