import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  useState,
  type ReactNode
} from "react";

/* ------------------------------------------------------------------ icons */

const PATHS: Record<string, ReactNode> = {
  home: (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M10 21v-6h4v6" />
    </>
  ),
  bot: (
    <>
      <rect x="4" y="8" width="16" height="12" rx="4" />
      <path d="M12 4v4M9 14h.01M15 14h.01M9.5 17h5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 13 9 5 9-5M3 17l9 5 9-5" />
    </>
  ),
  pulse: <path d="M3 12h4l2.5-6 4 13L16 12h5" />,
  chat: (
    <>
      <path d="M21 12a8 8 0 0 1-8 8H7l-4 3v-6a8 8 0 0 1 8-11 8 8 0 0 1 10 6Z" />
      <path d="M8 11h8M8 15h5" />
    </>
  ),
  code: <path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14" />,
  github: (
    <path d="M9 19c-4.5 1.5-4.5-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6A4.7 4.7 0 0 0 18.8 6 4.4 4.4 0 0 0 18.7 3s-1.1-.3-3.5 1.3a12 12 0 0 0-6.4 0C6.4 2.7 5.3 3 5.3 3a4.4 4.4 0 0 0-.1 3A4.7 4.7 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  play: <path d="M7 4.5 20 12 7 19.5v-15Z" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.1a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  back: <path d="M15 5l-7 7 7 7" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  copy: (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2.5" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </>
  ),
  check: <path d="m4 12.5 5 5L20 6.5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  trash: (
    <>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </>
  ),
  send: <path d="M4 12 21 4l-7 17-3-7-7-2Z" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </>
  ),
  clip: (
    <path d="M21 11.5 12 20a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.2-8.2" />
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="m21 16-5-5-9 9" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="12" height="12" rx="3" />
      <path d="m15 11 6-4v10l-6-4" />
    </>
  ),
  volume: (
    <>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" />
    </>
  ),
  file: (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" />
      <path d="M14 3v6h6" />
    </>
  ),
  chevron: <path d="m9 6 6 6-6 6" />,
  crown: <path d="m3 8 4 9h10l4-9-6 4-3-6-3 6-6-4Z" />,
  zap: <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />,
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="3" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </>
  ),
  download: <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 21h16" />,
  upload: <path d="M12 21V9m0 0 4 4m-4-4-4 4M4 3h16" />,
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z" />
    </>
  ),
  branch: (
    <>
      <circle cx="6" cy="5" r="2.5" />
      <circle cx="6" cy="19" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <path d="M6 7.5v9M18 10.5c0 4-6 3.5-10 6" />
    </>
  ),
  sparkle: (
    <>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
      <path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16Z" />
    </>
  ),
  folder: (
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
  ),
  terminal: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m7 9 3 3-3 3M13 15h4" />
    </>
  ),
  brain: (
    <>
      <path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-1 5.8V16a3 3 0 0 0 4 2.8V20h3V4H9Z" />
      <path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 1 5.8V16a3 3 0 0 1-4 2.8V20h-3" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    </>
  ),
  stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
  alert: (
    <>
      <path d="M12 3 2 21h20L12 3Z" />
      <path d="M12 9v5M12 18h.01" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  chart: <path d="M4 20V6M10 20V10M16 20v-7M22 20H2" />,
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 9-9M17 6l2 2M15 8l2 2" />
    </>
  )
};

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 20,
  strokeWidth = 1.8,
  className,
  style,
  filled = false
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
  filled?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name] ?? null}
    </svg>
  );
}

/* ------------------------------------------------------------------ toast */

export type ToastTone = "info" | "success" | "error";
type ToastItem = { id: number; message: string; tone: ToastTone };

let toastItems: ToastItem[] = [];
const toastListeners = new Set<(items: ToastItem[]) => void>();
let toastSeq = 0;

export function toast(message: string, tone: ToastTone = "info"): void {
  const item = { id: ++toastSeq, message, tone };
  toastItems = [...toastItems.slice(-2), item];
  toastListeners.forEach((listener) => listener(toastItems));
  setTimeout(() => {
    toastItems = toastItems.filter((entry) => entry.id !== item.id);
    toastListeners.forEach((listener) => listener(toastItems));
  }, 4200);
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>(toastItems);
  useEffect(() => {
    toastListeners.add(setItems);
    return () => {
      toastListeners.delete(setItems);
    };
  }, []);
  if (items.length === 0) return null;
  return (
    <output className="toaster" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast ${item.tone}`}>
          {item.message}
        </div>
      ))}
    </output>
  );
}

/* ------------------------------------------------------------------ layout */

export function Page({
  title,
  subtitle,
  onBack,
  right,
  children
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="screen">
      <div className="row between" style={{ marginBottom: 16 }}>
        <div className="row grow" style={{ gap: 10 }}>
          {onBack ? (
            <button
              type="button"
              className="icon-btn"
              onClick={onBack}
              aria-label="Go back"
            >
              <Icon name="back" size={18} />
            </button>
          ) : null}
          <div className="grow">
            <h1 className="title-lg">{title}</h1>
            {subtitle ? <div className="muted">{subtitle}</div> : null}
          </div>
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

export function SectionHeader({
  title,
  icon,
  action,
  onAction
}: {
  title: string;
  icon?: IconName;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="section-head">
      <div className="section-title">
        {icon ? <Icon name={icon} size={17} /> : null}
        {title}
      </div>
      {action && onAction ? (
        <button type="button" className="section-action" onClick={onAction}>
          {action}
          <Icon name="chevron" size={13} />
        </button>
      ) : null}
    </div>
  );
}

export function Card({
  children,
  className = "",
  style,
  onClick
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
}) {
  if (onClick) {
    return (
      <button
        type="button"
        className={`card ${className}`}
        onClick={onClick}
        style={{ textAlign: "left", width: "100%", color: "inherit", ...style }}
      >
        {children}
      </button>
    );
  }
  return (
    <div className={`card ${className}`} style={style}>
      {children}
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = "default",
  size = "default",
  loading = false,
  disabled = false,
  type = "button",
  block = false
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "default" | "primary" | "gold" | "ghost" | "danger";
  size?: "default" | "small";
  loading?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  block?: boolean;
}) {
  const classes = [
    "btn",
    variant !== "default" ? variant : "",
    size === "small" ? "small" : "",
    block ? "block" : ""
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type={type}
      className={classes}
      onClick={onClick}
      disabled={disabled || loading}
    >
      {loading ? <span className="spinner" /> : null}
      {children}
    </button>
  );
}

export function Badge({
  children,
  tone = "info"
}: {
  children: ReactNode;
  tone?: "ok" | "warn" | "err" | "info" | "default";
}) {
  return (
    <span className={`badge ${tone === "default" ? "" : tone}`}>
      {children}
    </span>
  );
}

export function Field({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="progress">
      <i
        style={{
          width: `${Math.round(Math.min(Math.max(value, 0), 1) * 100)}%`
        }}
      />
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" />;
}

export function Empty({
  icon = "sparkle",
  title,
  detail
}: {
  icon?: IconName;
  title: string;
  detail?: string;
}) {
  return (
    <div className="empty">
      <Icon name={icon} size={30} />
      <div style={{ fontWeight: 700, color: "#cfe0ff", marginBottom: 4 }}>
        {title}
      </div>
      {detail ? <div>{detail}</div> : null}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <div className="error-note">{children}</div>;
}

export function InfoNote({ children }: { children: ReactNode }) {
  return <div className="info-note">{children}</div>;
}

export function WarnNote({ children }: { children: ReactNode }) {
  return <div className="warn-note">{children}</div>;
}

export function Sheet({
  open,
  title,
  onClose,
  children
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="sheet-backdrop">
      <button
        type="button"
        className="sheet-scrim"
        aria-label={`Close ${title}`}
        onClick={onClose}
      />
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a native <dialog> cannot be anchored as this bottom sheet without changing its layout */}
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <div className="title-md">{title}</div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function KV({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="kv">
      <span>{label}</span>
      <span style={{ textAlign: "right" }}>{value}</span>
    </div>
  );
}

export function CopyButton({
  value,
  label = "Copy"
}: {
  value: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="mini-btn"
      style={{ width: "auto", padding: "0 8px", fontSize: 10 }}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          toast("Clipboard is unavailable in this browser.", "error");
        }
      }}
    >
      <Icon name={copied ? "check" : "copy"} size={12} />
      <span style={{ marginLeft: 4 }}>{copied ? "Copied" : label}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ markdown */

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*|\[[^\]\n]+\]\((?:https?:\/\/)[^)\s]+\))/g;
  let last = 0;
  let match = pattern.exec(text);
  let index = 0;
  while (match) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-i${index++}`;
    if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer noopener"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }
    last = pattern.lastIndex;
    match = pattern.exec(text);
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  return (
    <pre>
      <div className="code-head">
        <span>{lang || "code"}</span>
        <CopyButton value={code} />
      </div>
      <code>{code}</code>
    </pre>
  );
}

export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => {
    const parts: ReactNode[] = [];
    const pattern = /```([a-zA-Z0-9_+.-]*)\n([\s\S]*?)```/g;
    let last = 0;
    let match = pattern.exec(text);
    let blockKey = 0;
    while (match) {
      if (match.index > last) {
        parts.push(
          <TextBlock
            key={`t${blockKey++}`}
            text={text.slice(last, match.index)}
          />
        );
      }
      parts.push(
        <CodeBlock
          key={`c${blockKey++}`}
          code={match[2].replace(/\s+$/, "")}
          lang={match[1]}
        />
      );
      last = pattern.lastIndex;
      match = pattern.exec(text);
    }
    if (last < text.length) {
      parts.push(<TextBlock key={`t${blockKey++}`} text={text.slice(last)} />);
    }
    return parts;
  }, [text]);

  return <div className="md">{blocks}</div>;
}

function TextBlock({ text }: { text: string }) {
  const lines = text.split("\n");
  const nodes: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let paragraph: string[] = [];
  let key = 0;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    nodes.push(
      <p key={`p${key++}`}>{renderInline(paragraph.join(" "), `p${key}`)}</p>
    );
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => (
      <li key={`li${index}`}>{renderInline(item, `l${key}-${index}`)}</li>
    ));
    nodes.push(
      list.ordered ? (
        <ol key={`ol${key++}`}>{items}</ol>
      ) : (
        <ul key={`ul${key++}`}>{items}</ul>
      )
    );
    list = null;
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      const content = renderInline(heading[2], `h${key}`);
      const headingKey = `h${key++}`;
      nodes.push(
        level === 1 ? (
          <h1 key={headingKey}>{content}</h1>
        ) : level === 2 ? (
          <h2 key={headingKey}>{content}</h2>
        ) : (
          <h3 key={headingKey}>{content}</h3>
        )
      );
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(bullet[1]);
      continue;
    }
    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ordered) {
      flushParagraph();
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(ordered[1]);
      continue;
    }
    if (line.startsWith("> ")) {
      flushParagraph();
      flushList();
      nodes.push(
        <blockquote key={`q${key++}`}>
          {renderInline(line.slice(2), `q${key}`)}
        </blockquote>
      );
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flushParagraph();
      flushList();
      nodes.push(<hr key={`hr${key++}`} />);
      continue;
    }
    if (line.startsWith("|")) {
      // Render simple tables row by row; the studio rarely needs full tables.
      flushParagraph();
      flushList();
      const cells = line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim());
      if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
      nodes.push(
        <div key={`row${key++}`} className="kv">
          {cells.map((cell, index) => (
            <span key={index}>{renderInline(cell, `c${key}-${index}`)}</span>
          ))}
        </div>
      );
      continue;
    }
    if (list) {
      flushList();
    }
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return <>{nodes}</>;
}

/* ------------------------------------------------------------------ misc */

export function useAsyncAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<void>) => {
    setPending(true);
    setError("");
    try {
      await action();
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Something went wrong.";
      setError(message);
      toast(message, "error");
    } finally {
      setPending(false);
    }
  };
  return { run, pending, error, setError };
}

export function useInterval(callback: () => void, ms: number) {
  const ref = useRef(callback);
  useEffect(() => {
    ref.current = callback;
  }, [callback]);
  useEffect(() => {
    const timer = setInterval(() => ref.current(), ms);
    return () => clearInterval(timer);
  }, [ms]);
}

export const AppContext = createContext<{
  refresh: () => void;
  signOut: () => Promise<void>;
} | null>(null);

export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("AppContext missing");
  return context;
}
