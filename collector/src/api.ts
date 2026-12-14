export const API = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

export type Stream = "wet" | "dry" | "reject";
export type Rating = "clean" | "minor" | "major";

export const STREAMS: Stream[] = ["wet", "dry", "reject"];
export const RATINGS: Rating[] = ["clean", "minor", "major"];

export const STREAM_INFO: Record<Stream, { label: string; short: string; where: string; tone: string }> = {
  wet: { label: "Wet waste", short: "Wet", where: "Green bin", tone: "bg-mint" },
  dry: { label: "Dry waste", short: "Dry", where: "Reusable bag or bin", tone: "bg-sky" },
  reject: { label: "Reject waste", short: "Reject", where: "Red bin", tone: "bg-blush" },
};

export const RATING_INFO: Record<Rating, { label: string; help: string; tone: string }> = {
  clean: { label: "Clean", help: "Properly segregated", tone: "bg-mint" },
  minor: { label: "Minor", help: "A few wrong items", tone: "bg-butter" },
  major: { label: "Major", help: "Badly mixed", tone: "bg-blush" },
};

export interface Collector { id: string; name: string; code: string }

export interface Bin {
  id: string;
  block: string;
  stream: Stream;
  label: string;
  where: string;
  qr: string;
  checked: boolean;
  rating: Rating | null;
  checkedAt: string | null;
}

export interface RouteData {
  collector: { id: string; name: string };
  blocks: string[];
  bins: Bin[];
  done: number;
  total: number;
}

export interface Check {
  id: number;
  binId: string;
  block: string;
  stream: Stream;
  rating: Rating;
  note: string;
  hasPhoto?: boolean;
  createdAt: string;
}

export interface Today {
  checks: number;
  total: number;
  byRating: Record<Rating, number>;
  kg: Record<Stream, number>;
  recent: Check[];
}

let code = "";
export const setCode = (c: string) => { code = c; };

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(code ? { "x-collector-code": code } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status})`);
  return data as T;
}

export const api = {
  login: (c: string) => call<Collector & { society: string }>("/collector/login", { code: c }),
  route: () => call<RouteData>("/collector/route"),
  today: () => call<Today>("/collector/today"),
  scan: (text: string) => call<{ id: string; block: string; stream: Stream }>("/collector/scan", { text }),
  check: (c: { block: string; stream: Stream; rating: Rating; note: string; image?: string }) =>
    call<Check>("/collector/checks", c),
  weight: (w: { block: string; stream: Stream; kg: number }) =>
    call<{ id: number }>("/collector/weights", w),
};

// The code is the whole session. It is kept so a collector doesn't retype it at
// every bin, and cleared the moment they sign out.
const KEY = "sg-collector";

export function loadSaved(): Collector | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || "null");
    if (c && typeof c.code === "string" && typeof c.id === "string" && typeof c.name === "string") {
      setCode(c.code);
      return c;
    }
  } catch { /* nothing saved */ }
  return null;
}

export function save(c: Collector | null) {
  try {
    if (c) { localStorage.setItem(KEY, JSON.stringify(c)); setCode(c.code); }
    else { localStorage.removeItem(KEY); setCode(""); }
  } catch { /* storage unavailable */ }
}
