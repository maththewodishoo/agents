import { useState } from "react";
import type { Bootstrap, ResearchView } from "../../shared";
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
  Markdown,
  Page,
  SectionHeader,
  toast
} from "../ui-bits";

export function ResearchScreen({
  bootstrap,
  navigate
}: {
  bootstrap: Bootstrap;
  navigate: Navigate;
}) {
  const list = useResource<{ research: ResearchView[] }>("/api/research");
  const [question, setQuestion] = useState("");
  const [urls, setUrls] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const searchReady = bootstrap.capabilities.find(
    (capability) => capability.id === "search"
  )?.available;

  const run = async () => {
    if (!question.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/research", {
        method: "POST",
        body: JSON.stringify({
          question: question.trim(),
          urls: urls
            .split(/[\s,]+/)
            .map((value) => value.trim())
            .filter((value) => value.startsWith("http"))
            .slice(0, 4)
        })
      });
      setQuestion("");
      setUrls("");
      await list.reload();
      toast("Research report saved with sources.", "success");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/api/research/${id}`, { method: "DELETE" });
      await list.reload();
    } catch (caught) {
      toast(errorMessage(caught), "error");
    }
  };

  return (
    <Page
      title="Research"
      subtitle="Sources, summaries, exportable reports"
      onBack={() => navigate("home")}
    >
      <Card className="pad stack">
        <Field label="Research question">
          <textarea
            className="textarea"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="What are the free-tier limits of Workers AI and D1?"
            maxLength={2000}
          />
        </Field>
        <Field label="Source URLs (optional, one per line)">
          <textarea
            className="textarea"
            style={{ minHeight: 70 }}
            value={urls}
            onChange={(event) => setUrls(event.target.value)}
            placeholder={
              "https://developers.cloudflare.com/workers-ai/\nhttps://developers.cloudflare.com/d1/platform/limits/"
            }
          />
        </Field>
        {!searchReady ? (
          <InfoNote>
            No search provider is configured, so research needs explicit URLs.
            Add a Tavily or Brave key in Settings to search automatically.
          </InfoNote>
        ) : (
          <InfoNote>
            A search provider is configured. Explicit URLs are still fetched
            directly and cited first.
          </InfoNote>
        )}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Button variant="primary" block loading={busy} onClick={run}>
          <Icon name="search" size={15} /> Research with sources
        </Button>
        <div className="tiny">
          Pages are fetched over HTTP, stripped of scripts, and summarised by{" "}
          {bootstrap.assistantModel}. Only public http(s) pages are reachable;
          logins and JavaScript-only pages are not.
        </div>
      </Card>

      <SectionHeader
        title={`Reports (${list.data?.research.length ?? 0})`}
        icon="file"
        action="Refresh"
        onAction={() => void list.reload()}
      />

      {list.error ? <ErrorNote>{list.error}</ErrorNote> : null}
      {!list.data || list.data.research.length === 0 ? (
        <Card>
          <Empty
            icon="search"
            title="No research yet"
            detail="Ask a question or paste sources to build a cited report."
          />
        </Card>
      ) : (
        <div className="stack">
          {list.data.research.map((report) => (
            <Card key={report.id} className="pad stack">
              <div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>
                  {report.question}
                </div>
                <div className="tiny">
                  {formatRelative(report.createdAt)} · {report.model} ·{" "}
                  {report.sources.length} source
                  {report.sources.length === 1 ? "" : "s"}
                </div>
              </div>
              <details>
                <summary className="muted" style={{ padding: "4px 0" }}>
                  Read the report
                </summary>
                <div style={{ marginTop: 8 }}>
                  <Markdown text={report.summary} />
                </div>
              </details>
              {report.sources.length > 0 ? (
                <div className="stack" style={{ gap: 4 }}>
                  {report.sources.map((source, index) => (
                    <a
                      key={`${source.url}-${index}`}
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="tiny"
                      style={{ display: "block" }}
                    >
                      [{index + 1}] {source.title || source.url}
                    </a>
                  ))}
                </div>
              ) : null}
              <div className="btn-row">
                <a
                  className="btn small ghost"
                  href={`/api/research/${report.id}/export`}
                  download
                >
                  <Icon name="download" size={13} /> Export Markdown
                </a>
                <Button
                  variant="ghost"
                  size="small"
                  onClick={() => void remove(report.id)}
                >
                  <Icon name="trash" size={13} /> Delete
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Page>
  );
}
