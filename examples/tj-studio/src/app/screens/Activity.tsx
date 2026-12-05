import type { ActivityView, Bootstrap } from "../../shared";
import { formatRelative, statusTone, useResource } from "../api";
import type { Navigate } from "../types";
import {
  Badge,
  Card,
  Empty,
  ErrorNote,
  Icon,
  Page,
  SectionHeader
} from "../ui-bits";

type TaskRow = {
  id: string;
  agent: string;
  title: string;
  status: string;
  created_at: number;
  finished_at: number | null;
};

type Performance = {
  agent: string;
  total: number;
  completed: number;
  failed: number;
  avgMs: number;
};

export function ActivityScreen({
  bootstrap,
  navigate
}: {
  bootstrap: Bootstrap;
  refresh: () => Promise<void>;
  navigate: Navigate;
}) {
  const feed = useResource<{
    activity: ActivityView[];
    taskHistory: TaskRow[];
  }>("/api/activity", [bootstrap.stats.completedTasks]);
  const performance = useResource<{ performance: Performance[] }>(
    "/api/agents/performance"
  );

  return (
    <Page
      title="Activity"
      subtitle="Everything recorded by the studio"
      onBack={() => navigate("home")}
    >
      {feed.error ? <ErrorNote>{feed.error}</ErrorNote> : null}

      <div
        className="metrics"
        style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
      >
        <div className="metric">
          <Icon name="check" size={20} style={{ color: "var(--green)" }} />
          <div>
            <div className="metric-value">{bootstrap.stats.completedTasks}</div>
            <div className="metric-label">Completed</div>
          </div>
        </div>
        <div className="metric">
          <Icon name="pulse" size={20} style={{ color: "var(--cyan)" }} />
          <div>
            <div className="metric-value">
              {feed.data?.taskHistory.length ?? 0}
            </div>
            <div className="metric-label">Task records</div>
          </div>
        </div>
        <div className="metric">
          <Icon name="folder" size={20} style={{ color: "var(--gold)" }} />
          <div>
            <div className="metric-value">{bootstrap.stats.projects}</div>
            <div className="metric-label">Projects</div>
          </div>
        </div>
      </div>

      <SectionHeader title="Agent performance" icon="chart" />
      <Card className="pad">
        {!performance.data || performance.data.performance.length === 0 ? (
          <div className="muted">
            No completed runs yet. Performance is computed from stored task
            records, never estimated.
          </div>
        ) : (
          performance.data.performance.map((entry) => {
            const rate =
              entry.total > 0
                ? Math.round((entry.completed / entry.total) * 100)
                : 0;
            return (
              <div key={entry.agent} className="list-row">
                <div className="grow">
                  <div className="row between">
                    <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                      {entry.agent}
                    </span>
                    <span className="tiny">
                      {entry.completed}/{entry.total} completed
                    </span>
                  </div>
                  <div className="progress" style={{ marginTop: 6 }}>
                    <i style={{ width: `${rate}%` }} />
                  </div>
                  <div className="tiny" style={{ marginTop: 4 }}>
                    {entry.failed} failed · avg {Math.round(entry.avgMs / 1000)}
                    s
                  </div>
                </div>
              </div>
            );
          })
        )}
      </Card>

      <SectionHeader title="Task history" icon="layers" />
      <Card className="pad">
        {!feed.data || feed.data.taskHistory.length === 0 ? (
          <Empty
            icon="bot"
            title="No tasks recorded"
            detail="Run an agent to start the log."
          />
        ) : (
          feed.data.taskHistory.slice(0, 25).map((task) => (
            <div key={task.id} className="list-row">
              <div className="grow">
                <div className="row between">
                  <span style={{ fontSize: 12.5, fontWeight: 650 }}>
                    {task.title}
                  </span>
                  <Badge tone={statusTone(task.status)}>{task.status}</Badge>
                </div>
                <div className="tiny">
                  {task.agent} · {formatRelative(task.created_at)}
                  {task.finished_at
                    ? ` · ${Math.max(1, Math.round((task.finished_at - task.created_at) / 1000))}s`
                    : ""}
                </div>
              </div>
            </div>
          ))
        )}
      </Card>

      <SectionHeader
        title="Event feed"
        icon="pulse"
        action="Refresh"
        onAction={() => void feed.reload()}
      />
      <Card className="pad">
        {!feed.data || feed.data.activity.length === 0 ? (
          <Empty icon="pulse" title="No events yet" />
        ) : (
          feed.data.activity.map((item) => (
            <div key={item.id} className="list-row">
              <Badge tone={statusTone(item.status)}>{item.kind}</Badge>
              <div className="grow">
                <div style={{ fontSize: 12.5 }}>{item.title}</div>
                <div className="tiny">
                  {formatRelative(item.createdAt)}
                  {item.detail ? ` · ${item.detail}` : ""}
                </div>
              </div>
            </div>
          ))
        )}
      </Card>
    </Page>
  );
}
