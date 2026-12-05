import { useEffect, useMemo, useRef, useState } from "react";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import type { UIMessage } from "ai";
import type { Bootstrap } from "../../shared";
import { api, errorMessage } from "../api";
import type { Navigate } from "../types";
import {
  Badge,
  Button,
  Card,
  CopyButton,
  Empty,
  Icon,
  Markdown,
  Page,
  Sheet,
  toast
} from "../ui-bits";

type SpeechTranscript = Record<number, { transcript: string }>;
type SpeechResultEvent = {
  results: Record<number, SpeechTranscript> & { length: number };
  resultIndex: number;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

function getSpeechRecognition(): (new () => SpeechRecognitionLike) | null {
  const scope = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function messageText(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => (part as { type: "text"; text: string }).text)
    .join("");
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
}

export function AssistantScreen({
  bootstrap,
  navigate
}: {
  bootstrap: Bootstrap;
  navigate: Navigate;
}) {
  const [conversationId, setConversationId] = useState<string | null>(() =>
    localStorage.getItem("tj:conversation")
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const createConversation = async (): Promise<string | null> => {
    setCreating(true);
    try {
      const result = await api<{ conversation: { id: string; title: string } }>(
        "/api/conversations",
        { method: "POST", body: JSON.stringify({ title: "New conversation" }) }
      );
      localStorage.setItem("tj:conversation", result.conversation.id);
      setConversationId(result.conversation.id);
      return result.conversation.id;
    } catch (error) {
      toast(errorMessage(error), "error");
      return null;
    } finally {
      setCreating(false);
    }
  };

  useEffect(() => {
    if (!conversationId) void createConversation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  return (
    <Page
      title="AI Assistant"
      subtitle="Streaming, persistent conversations"
      onBack={() => navigate("home")}
      right={
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="icon-btn"
            aria-label="Conversation history"
            onClick={() => setHistoryOpen(true)}
          >
            <Icon name="clock" size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="New conversation"
            onClick={() => void createConversation()}
            disabled={creating}
          >
            <Icon name="plus" size={18} />
          </button>
        </div>
      }
    >
      {conversationId ? (
        <ChatSession
          key={conversationId}
          conversationId={conversationId}
          bootstrap={bootstrap}
          onOpenHistory={() => setHistoryOpen(true)}
        />
      ) : (
        <Card>
          <Empty
            icon="chat"
            title="Preparing your conversation"
            detail="Setting up a persistent chat thread…"
          />
        </Card>
      )}

      <Sheet
        open={historyOpen}
        title="Conversations"
        onClose={() => setHistoryOpen(false)}
      >
        <HistoryList
          current={conversationId}
          onNew={async () => {
            const created = await createConversation();
            if (created) setHistoryOpen(false);
          }}
          onSelect={(id) => {
            localStorage.setItem("tj:conversation", id);
            setConversationId(id);
            setHistoryOpen(false);
          }}
          onDelete={async (id) => {
            try {
              await api(`/api/conversations/${id}`, { method: "DELETE" });
              if (id === conversationId) {
                localStorage.removeItem("tj:conversation");
                setConversationId(null);
              }
              setHistoryOpen(false);
              toast("Conversation removed from history.", "success");
            } catch (error) {
              toast(errorMessage(error), "error");
            }
          }}
        />
      </Sheet>
    </Page>
  );
}

function HistoryList({
  current,
  onNew,
  onSelect,
  onDelete
}: {
  current: string | null;
  onNew: () => void;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<
    { id: string; title: string; updatedAt: number }[]
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // oxlint-disable-next-line react/set-state-in-effect -- reload the list whenever the query changes; showing the loading state first is intended
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const result = await api<{
          conversations: { id: string; title: string; updatedAt: number }[];
        }>(`/api/conversations?q=${encodeURIComponent(query)}`);
        if (active) setItems(result.conversations);
      } catch {
        if (active) setItems([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="stack">
      <input
        className="input"
        placeholder="Search conversations"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <Button variant="primary" onClick={onNew}>
        <Icon name="plus" size={15} /> New conversation
      </Button>
      {loading ? <div className="skeleton" style={{ height: 40 }} /> : null}
      {items.length === 0 && !loading ? (
        <div className="muted">No conversations match that search.</div>
      ) : (
        items.map((item) => (
          <div key={item.id} className="row between" style={{ gap: 8 }}>
            <button
              type="button"
              onClick={() => onSelect(item.id)}
              style={{
                background: "none",
                border: 0,
                color: "inherit",
                textAlign: "left",
                padding: "8px 0",
                flex: 1,
                minWidth: 0
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                {item.title}
                {item.id === current ? " · current" : ""}
              </div>
              <div className="tiny">
                {new Date(item.updatedAt).toLocaleString()}
              </div>
            </button>
            <button
              type="button"
              className="mini-btn"
              aria-label="Delete conversation"
              onClick={() => onDelete(item.id)}
            >
              <Icon name="trash" size={14} />
            </button>
          </div>
        ))
      )}
    </div>
  );
}

function ChatSession({
  conversationId,
  bootstrap,
  onOpenHistory
}: {
  conversationId: string;
  bootstrap: Bootstrap;
  onOpenHistory: () => void;
}) {
  const agent = useAgent({ agent: "Assistant", name: conversationId });
  const chat = useAgentChat({ agent, experimental_throttle: 100 });
  const controls = chat as unknown as {
    stop?: () => void;
    regenerate?: () => void;
    error?: Error | null;
  };
  const [input, setInput] = useState("");
  const [model, setModel] = useState(
    () => localStorage.getItem("tj:model") ?? bootstrap.assistantModel
  );
  const [attachments, setAttachments] = useState<File[]>([]);
  const [listening, setListening] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const renamed = useRef(false);

  const isStreaming = chat.status === "streaming";
  const models = useMemo(() => {
    const options = [...bootstrap.models];
    if (!options.some((entry) => entry.id === model)) {
      options.unshift({
        id: model,
        label: model,
        provider: model.startsWith("@cf/") ? "workers-ai" : "configured",
        vision: false,
        free: model.startsWith("@cf/")
      });
    }
    return options;
  }, [bootstrap.models, model]);

  useEffect(() => {
    if (!chat.messages.length) return;
    scroller.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.messages]);

  useEffect(() => {
    if (!agent.state) return;
    void agent.call("setModel", [model]).catch((error: unknown) => {
      toast(errorMessage(error), "error");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.state, model]);

  const changeModel = async (next: string) => {
    setModel(next);
    localStorage.setItem("tj:model", next);
    try {
      await agent.call("setModel", [next]);
      toast("Model switched for this conversation.", "success");
    } catch (error) {
      toast(errorMessage(error), "error");
    }
  };

  const send = async () => {
    const text = input.trim();
    if ((!text && attachments.length === 0) || isStreaming) return;
    const parts: UIMessage["parts"] = [];
    if (text) parts.push({ type: "text", text });
    for (const file of attachments) {
      if (file.type.startsWith("image/")) {
        const url = await fileToDataUrl(file);
        parts.push({
          type: "file",
          mediaType: file.type,
          filename: file.name,
          url
        } as UIMessage["parts"][number]);
      } else if (
        file.type.startsWith("text/") ||
        /\.(md|txt|json|ts|tsx|js|jsx|css|html|py|yml|yaml|sql|sh)$/i.test(
          file.name
        )
      ) {
        const content = (await file.text()).slice(0, 30_000);
        parts.push({
          type: "text",
          text: `\n\nAttached file \`${file.name}\`:\n\`\`\`\n${content}\n\`\`\``
        });
      } else {
        toast(`${file.name} is not a supported attachment type.`, "error");
        return;
      }
    }
    setInput("");
    setAttachments([]);
    try {
      await chat.sendMessage({ role: "user", parts });
      if (!renamed.current) {
        renamed.current = true;
        const title = (text || attachments[0]?.name || "Attachment")
          .slice(0, 70)
          .replace(/\s+/g, " ");
        await api(`/api/conversations/${conversationId}`, {
          method: "PATCH",
          body: JSON.stringify({ title })
        }).catch(() => undefined);
      }
    } catch (error) {
      toast(errorMessage(error), "error");
    }
  };

  const regenerate = async () => {
    if (controls.regenerate) {
      controls.regenerate();
      return;
    }
    const lastUser = [...chat.messages]
      .reverse()
      .find((message) => message.role === "user");
    const text = lastUser ? messageText(lastUser) : "";
    if (!text) {
      toast("There is nothing to regenerate yet.", "error");
      return;
    }
    await chat.sendMessage({
      role: "user",
      parts: [{ type: "text", text }]
    });
  };

  const toggleMic = () => {
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      toast(
        "Voice input is not supported by this browser. Safari on iOS 14.5+ or Chrome works.",
        "error"
      );
      return;
    }
    if (listening) {
      recognition.current?.stop();
      setListening(false);
      return;
    }
    const instance = new Recognition();
    instance.lang = "en-US";
    instance.interimResults = true;
    instance.continuous = false;
    instance.onresult = (event) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const alternative = event.results[i]?.[0];
        if (alternative) transcript += alternative.transcript;
      }
      setInput((previous) => `${previous} ${transcript}`.trim());
    };
    instance.onerror = () => {
      setListening(false);
      toast("Microphone permission was refused.", "error");
    };
    instance.onend = () => setListening(false);
    recognition.current = instance;
    instance.start();
    setListening(true);
  };

  const visionWarning = attachments.some((file) =>
    file.type.startsWith("image/")
  );

  return (
    <div className="chat-wrap">
      <div className="row between" style={{ marginBottom: 10 }}>
        <select
          className="select"
          style={{ maxWidth: 230, minHeight: 36, fontSize: 12 }}
          value={model}
          onChange={(event) => void changeModel(event.target.value)}
          aria-label="Assistant model"
        >
          {models.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
        <Badge
          tone={isStreaming ? "warn" : chat.status === "error" ? "err" : "ok"}
        >
          {isStreaming
            ? "Streaming"
            : chat.status === "error"
              ? "Error"
              : "Ready"}
        </Badge>
      </div>

      {chat.messages.length === 0 ? (
        <Card>
          <Empty
            icon="sparkle"
            title="Ask anything"
            detail="The assistant can read your projects and memory, write code, and stream real model output."
          />
          <div className="chip-row" style={{ padding: "0 14px 14px" }}>
            {[
              "Summarise my projects",
              "Review this error…",
              "Plan a mobile landing page"
            ].map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className="chip"
                onClick={() => setInput(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </Card>
      ) : (
        <div className="chat-scroll">
          {chat.messages.map((message) => (
            <div
              key={message.id}
              className={`msg ${message.role === "user" ? "user" : "assistant"}`}
            >
              {message.parts.map((part, index) => {
                if (part.type === "text") {
                  return (
                    <Markdown
                      key={`${message.id}-t${index}`}
                      text={(part as { type: "text"; text: string }).text}
                    />
                  );
                }
                if (part.type === "file") {
                  const file = part as {
                    type: "file";
                    mediaType?: string;
                    url?: string;
                    filename?: string;
                  };
                  if (file.mediaType?.startsWith("image/") && file.url) {
                    return (
                      <img
                        key={`${message.id}-f${index}`}
                        src={file.url}
                        alt={file.filename ?? "attachment"}
                        style={{
                          maxWidth: "100%",
                          borderRadius: 10,
                          marginTop: 6
                        }}
                      />
                    );
                  }
                  return (
                    <div key={`${message.id}-f${index}`} className="tiny">
                      <Icon name="file" size={12} /> {file.filename ?? "file"}
                    </div>
                  );
                }
                if (
                  part.type.startsWith("tool-") ||
                  part.type === "dynamic-tool"
                ) {
                  return (
                    <div key={`${message.id}-p${index}`} className="tiny">
                      <Icon name="terminal" size={12} /> Tool:{" "}
                      {part.type.replace("tool-", "")}
                    </div>
                  );
                }
                return null;
              })}
              {message.role === "assistant" ? (
                <div className="row" style={{ marginTop: 6, gap: 4 }}>
                  <CopyButton value={messageText(message)} />
                </div>
              ) : null}
            </div>
          ))}
          {isStreaming ? (
            <div className="msg assistant">
              <span className="spinner" />
            </div>
          ) : null}
          <div ref={scroller} />
        </div>
      )}

      {controls.error ? (
        <div className="error-note" style={{ marginTop: 8 }}>
          {controls.error.message}
        </div>
      ) : null}

      {visionWarning ? (
        <div className="warn-note" style={{ marginTop: 8 }}>
          Image understanding depends on the selected model. Workers AI vision
          models can read images; text-only models will reject them.
        </div>
      ) : null}

      <div className="chat-composer">
        {attachments.length > 0 ? (
          <div className="chip-row" style={{ padding: "2px 4px 6px" }}>
            {attachments.map((file, index) => (
              <button
                key={`${file.name}-${index}`}
                type="button"
                className="chip active"
                onClick={() =>
                  setAttachments((current) =>
                    current.filter((_, position) => position !== index)
                  )
                }
              >
                {file.name} ✕
              </button>
            ))}
          </div>
        ) : null}
        <div className="composer-row">
          <textarea
            value={input}
            placeholder="Message your studio…"
            rows={1}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                window.innerWidth > 700
              ) {
                event.preventDefault();
                void send();
              }
            }}
          />
          {isStreaming ? (
            <button
              type="button"
              className="send-btn"
              aria-label="Stop generating"
              onClick={() => controls.stop?.()}
            >
              <Icon name="stop" size={16} filled />
            </button>
          ) : (
            <button
              type="button"
              className="send-btn"
              aria-label="Send message"
              disabled={!input.trim() && attachments.length === 0}
              onClick={() => void send()}
            >
              <Icon name="send" size={17} />
            </button>
          )}
        </div>
        <div className="composer-tools">
          <input
            ref={fileInput}
            type="file"
            multiple
            accept="image/*,text/*,.md,.json,.ts,.tsx,.js,.jsx,.css,.html,.py,.yml,.yaml,.sql"
            style={{ display: "none" }}
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              setAttachments((current) => [...current, ...files].slice(0, 4));
              event.target.value = "";
            }}
          />
          <button
            type="button"
            className="mini-btn"
            aria-label="Attach a file"
            onClick={() => fileInput.current?.click()}
          >
            <Icon name="clip" size={17} />
          </button>
          <button
            type="button"
            className={`mini-btn ${listening ? "on" : ""}`}
            aria-label="Voice input"
            onClick={toggleMic}
          >
            <Icon name="mic" size={17} />
          </button>
          <button
            type="button"
            className="mini-btn"
            aria-label="Conversation history"
            onClick={onOpenHistory}
          >
            <Icon name="clock" size={17} />
          </button>
          <div className="grow" />
          {chat.messages.length > 0 ? (
            <>
              <button
                type="button"
                className="mini-btn"
                aria-label="Regenerate last reply"
                onClick={() => void regenerate()}
              >
                <Icon name="refresh" size={16} />
              </button>
              <button
                type="button"
                className="mini-btn"
                aria-label="Clear conversation"
                onClick={async () => {
                  await chat.clearHistory();
                  toast("Conversation cleared.", "success");
                }}
              >
                <Icon name="trash" size={16} />
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
