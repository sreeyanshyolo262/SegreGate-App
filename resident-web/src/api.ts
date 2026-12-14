export const API = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

// Blocks at Ajmera Infinity.
export const BLOCKS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "P", "Q", "R", "S", "T", "Villows"] as const;
export type Block = (typeof BLOCKS)[number];

export interface Announcement {
  id: number;
  type: "notice" | "event" | "challenge";
  title: string;
  body: string;
  eventDate: string | null;
  eventTime: string | null;
  location: string | null;
  pinned: boolean;
  createdAt: string;
}

export type BinId = "wet" | "dry" | "reject" | "hazardous";
export type AnswerData =
  | { type: "bin"; item: string; countsAs?: string; bin: BinId; say: string; variants: { when: string; bin: BinId }[]; tips: string[] }
  | { type: "list"; title: string; bin: BinId | null; groups: { label: string; items: string[] }[]; note: string }
  | { type: "steps"; title: string; steps: string[]; note: string }
  | { type: "table"; title: string; columns: string[]; rows: string[][]; note: string }
  | { type: "fact"; title: string; highlight: string; points: string[] };

export interface Source { name: string; updatedAt: string | null }

export interface Answer {
  grounded: boolean;
  ai: boolean;
  isItem?: boolean;
  answer: string | null;
  card?: AnswerData | null;
  unavailable?: boolean;
  source: Source | null;
  related: { id: string; question: string }[];
}

export interface Faq {
  id: string;
  topic: string;
  question: string;
  answer: string;
  position: number;
  updatedAt: string;
}

export interface TroubleCheck { question: string; why: string; fix: string; source: string | null }
interface TroubleBase { counts: { faqs: number; guidelines: number }; consulted: { title: string; type: "FAQ" | "Guideline" }[] }
export type TroubleResult =
  | (TroubleBase & { kind: "missed"; checks: TroubleCheck[]; category: string })
  | (TroubleBase & { kind: "answer"; answer: string | null; card?: AnswerData | null; grounded: boolean; unavailable?: boolean; source?: Source | null });

export interface Session { block: Block; flat: string }

/** What the server made of a photo the on-device model wasn't sure about. */
export type VisionResult =
  | { kind: "bin"; scanId: number | null; card: AnswerData; confidence: number | null; source: Source | null }
  | { kind: "unclear"; reason: string }
  | { kind: "not_waste"; saw: string }
  | { kind: "not_covered"; item: string }
  | { kind: "unavailable" };

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" },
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
  login: (s: Session) => call<{ ok: boolean }>("/residents/login", s),
  announcements: () => call<Announcement[]>("/announcements"),
  faqs: () => call<Faq[]>("/faqs"),
  troubleshoot: (problem: string, s: Session) => call<TroubleResult>("/troubleshoot", { problem, ...s }),
  ask: (question: string, s: Session) => call<Answer>("/ask", { question, ...s }),

  // --- photo scan ---
  /** Ask the server's vision model about a photo the on-device model couldn't place. */
  vision: (image: string, hints: { label: string; confidence: number }[], s: Session) =>
    call<VisionResult>("/vision", { image, hints, ...s }),
  /** Record an answer the on-device model gave on its own. */
  logScan: (scan: { item: string; predicted: string; confidence: number; bin: BinId }, s: Session) =>
    call<{ id: number }>("/scans", { ...scan, ...s }),
  /** "That's not right": the resident says which bin it should have been. */
  correctScan: (id: number, bin: BinId) => call<{ ok: boolean }>(`/scans/${id}/correct`, { bin }),
};

const KEY = "sg-resident";
export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    return s && (BLOCKS as readonly string[]).includes(s.block) && /^\d{1,5}$/.test(s.flat) ? s : null;
  } catch { return null; }
}
export function saveSession(s: Session | null) {
  try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
