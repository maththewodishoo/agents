import { Icon } from "./ui";

export {
  Badge,
  Button,
  Card,
  CopyButton,
  Empty,
  ErrorNote,
  Field,
  InfoNote,
  KV,
  Markdown,
  Page,
  ProgressBar,
  SectionHeader,
  Sheet,
  Spinner,
  WarnNote,
  Icon,
  toast,
  useApp,
  useAsyncAction,
  useInterval
} from "./ui";

export function TJLogo({ size = 46 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="laurel"
    >
      <defs>
        <linearGradient id="tjGoldBits" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffe9a3" />
          <stop offset="55%" stopColor="#f5c542" />
          <stop offset="100%" stopColor="#c98a12" />
        </linearGradient>
      </defs>
      <path
        d="M14 50c-6-8-6-20 0-29M9 45c-4-7-4-16 0-22M50 21c6 9 6 21 0 29M55 23c4 6 4 15 0 22"
        stroke="url(#tjGoldBits)"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M19 8h26l-3 22a10 10 0 0 1-20 0L19 8Z"
        fill="rgba(8,12,26,.85)"
        stroke="url(#tjGoldBits)"
        strokeWidth="1.6"
      />
      <path
        d="M23 14h18l-2 15a7 7 0 0 1-14 0l-2-15Z"
        fill="rgba(245,197,66,.08)"
        stroke="url(#tjGoldBits)"
        strokeWidth="1"
      />
      <text
        x="32"
        y="33"
        textAnchor="middle"
        fontFamily="-apple-system, sans-serif"
        fontSize="15"
        fontWeight="800"
        fill="url(#tjGoldBits)"
      >
        TJ
      </text>
      <path
        d="m24 12 8-7 8 7-3 2-5-4-5 4-3-2Z"
        fill="url(#tjGoldBits)"
        opacity="0.95"
      />
    </svg>
  );
}

export function BellButton({
  count,
  onClick
}: {
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={`Notifications${count > 0 ? ` (${count} active)` : ""}`}
      onClick={onClick}
    >
      <Icon name="bell" size={17} />
      {count > 0 ? <span className="dot" /> : null}
    </button>
  );
}
