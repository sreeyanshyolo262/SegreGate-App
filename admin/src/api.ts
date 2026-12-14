export const API = (import.meta.env.VITE_API_URL as string) || "http://localhost:3000";

export const CATEGORIES = ["Wet waste", "Dry waste", "Reject waste", "Hazardous waste", "E-waste", "Pickup", "General"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Guideline {
  id: string;
  category: Category;
  question: string;
  answer: string;
  keywords: string[];
  source: string;
  updatedAt: string;
}

export type AnnType = "notice" | "event" | "challenge";
export interface Announcement {
  id: number;
  type: AnnType;
  title: string;
  body: string;
  eventDate: string | null;
  eventTime: string | null;
  location: string | null;
  pinned: boolean;
  createdAt: string;
}

export interface Stats {
  guidelines: number;
  announcements: number;
  residents: number;
  questionsWeek: number;
  answeredWeek: number;
  gaps: number;
  days: { date: string; asked: number; answered: number }[];
  gapList: { id: number; text: string; times: number; last: string; by: string | null }[];
}

export const FAQ_TOPICS = ["Rules", "Bins & liners", "Special cases", "Collection", "Help", "Why it matters"] as const;
export type FaqTopic = (typeof FAQ_TOPICS)[number];
export interface Faq { id: string; topic: FaqTopic; question: string; answer: string; position: number; updatedAt: string }

export interface Resident { block: string; flat: string; firstSeen: string; lastSeen: string }

export type Stream = "wet" | "dry" | "reject";
export type Rating = "clean" | "minor" | "major";
export const STREAMS: Stream[] = ["wet", "dry", "reject"];

export interface Collector { id: string; name: string; code: string; active: boolean; createdAt: string; lastSeen: string | null }
export interface BinSticker { id: string; block: string; stream: Stream; label: string; where: string; qr: string }

export interface Collection {
  days: number;
  checks: number;
  contamination: number | null;
  byRating: Record<Rating, number>;
  kg: Record<Stream, number>;
  blocks: { block: string; checks: number; contamination: number | null; kg: number }[];
  scans: { total: number; onDevice: number; vision: number; corrected: number; accuracy: number | null };
}

let key = "";
try { key = sessionStorage.getItem("sg-admin-key") ?? ""; } catch { /* storage unavailable */ }

export const hasKey = () => !!key;
export function setKey(k: string) {
  key = k;
  try { k ? sessionStorage.setItem("sg-admin-key", k) : sessionStorage.removeItem("sg-admin-key"); } catch { /* ignore */ }
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", "x-admin-key": key },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Is it running on " + API + "?");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/admin/login") { setKey(""); location.reload(); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  login: (password: string) => call<{ ok: boolean }>("/admin/login", "POST", { password }),
  stats: () => call<Stats>("/admin/stats"),
  residents: () => call<Resident[]>("/admin/residents"),
  resolveGap: (text: string) => call("/admin/questions/resolve", "POST", { text }),
  guidelines: () => call<Guideline[]>("/guidelines"),
  saveGuideline: (g: Partial<Guideline>) => (g.id ? call<Guideline>(`/guidelines/${g.id}`, "PUT", g) : call<Guideline>("/guidelines", "POST", g)),
  deleteGuideline: (id: string) => call(`/guidelines/${id}`, "DELETE"),
  faqs: () => call<Faq[]>("/faqs"),
  saveFaq: (f: Partial<Faq>) => (f.id ? call<Faq>(`/faqs/${f.id}`, "PUT", f) : call<Faq>("/faqs", "POST", f)),
  deleteFaq: (id: string) => call(`/faqs/${id}`, "DELETE"),
  announcements: () => call<Announcement[]>("/announcements"),
  saveAnnouncement: (a: Partial<Announcement>) => (a.id ? call<Announcement>(`/announcements/${a.id}`, "PUT", a) : call<Announcement>("/announcements", "POST", a)),
  deleteAnnouncement: (id: number) => call(`/announcements/${id}`, "DELETE"),

  // --- collectors and collection health ---
  collectors: () => call<Collector[]>("/admin/collectors"),
  addCollector: (name: string) => call<Collector>("/admin/collectors", "POST", { name }),
  setCollectorActive: (id: string, active: boolean) => call<Collector>(`/admin/collectors/${id}/active`, "POST", { active }),
  bins: () => call<BinSticker[]>("/admin/bins"),
  collection: () => call<Collection>("/admin/collection"),
};
