import type { ReactNode } from "react";
import type { Rating, Stream } from "./api";

const INK = "#12332a";
const BODY: Record<Stream, { body: string; shade: string; lid: string }> = {
  wet: { body: "#a8e6b8", shade: "#86d79c", lid: "#57bd7c" },
  dry: { body: "#bcd9ff", shade: "#9cc4f5", lid: "#6fa6ee" },
  reject: { body: "#ffc0c0", shade: "#f5a3a3", lid: "#e87f7f" },
};

/** A small drawn wheelie bin, lit from the left, matching the resident app's art. */
export function BinArt({ stream, size = 44 }: { stream: Stream; size?: number }) {
  const c = BODY[stream];
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <ellipse cx="32" cy="58" rx="19" ry="2.4" fill={INK} opacity=".16" />
      <path d="M17 24h30l-3.5 30H20.5z" fill={c.body} stroke={INK} strokeWidth="2.6" strokeLinejoin="round" />
      <path d="M40 24h7l-3.5 30h-6z" fill={c.shade} />
      <rect x="14" y="16" width="36" height="8" rx="3" fill={c.lid} stroke={INK} strokeWidth="2.6" />
      <rect x="27" y="11" width="10" height="5" rx="2" fill={c.lid} stroke={INK} strokeWidth="2.4" />
      <circle cx="24" cy="57" r="3.4" fill={INK} />
      <circle cx="40" cy="57" r="3.4" fill={INK} />
      {stream === "wet" && <path d="M26 36l4 4 8-9" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
      {stream === "reject" && <path d="M27 33l10 10m0-10l-10 10" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />}
      {stream === "dry" && <path d="M25.5 39a7 7 0 0 1 12-3.3l1.5 1.7m0-4.4v4.4h-4.4M38.5 41a7 7 0 0 1-12 3.3L25 42.6m0 4.4v-4.4h4.4" fill="none" stroke={INK} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

/** A tick, a nudge and a cross: how clean the bin was. */
export function RatingMark({ rating, size = 20 }: { rating: Rating; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      {rating === "clean" && <path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
      {rating === "minor" && <><circle cx="12" cy="12" r="8.5" fill="none" stroke={INK} strokeWidth="2.6" /><path d="M12 7.5v5.5" stroke={INK} strokeWidth="2.8" strokeLinecap="round" /><circle cx="12" cy="16.6" r="1.5" fill={INK} /></>}
      {rating === "major" && <path d="M6 6l12 12M18 6L6 18" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />}
    </svg>
  );
}

export function Card({ tone = "bg-white", soft = false, className = "", children }: { tone?: string; soft?: boolean; className?: string; children: ReactNode }) {
  return <div className={`${soft ? "card-soft" : "card"} ${tone} ${className}`}>{children}</div>;
}

export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total ? done / total : 0;
  return (
    <div className="h-3 w-full overflow-hidden rounded-full border-2 border-ink bg-white">
      <div className="h-full rounded-full bg-leaf transition-[width] duration-500" style={{ width: `${Math.round(pct * 100)}%` }} />
    </div>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <p className="flex items-center justify-center gap-2 py-10 text-sm font-medium opacity-60">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-ink/25 border-t-ink" />
      {label}
    </p>
  );
}
