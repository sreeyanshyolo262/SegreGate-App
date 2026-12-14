import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SOCIETY = 'ajmera-infinity';
export const SOCIETY_NAME = 'Ajmera Infinity';

const here = path.dirname(fileURLToPath(import.meta.url));
const iso = () => new Date().toISOString();
const day = (t) => String(t || '').slice(0, 10);

const toGuideline = (r) => ({
  id: r.id,
  category: r.category,
  question: r.question,
  answer: r.answer,
  keywords: r.keywords ? r.keywords.split(',').map((s) => s.trim()).filter(Boolean) : [],
  source: r.source,
  updatedAt: day(r.updated_at),
});

const toAnnouncement = (r) => ({
  id: r.id,
  type: r.type,
  title: r.title,
  body: r.body,
  eventDate: r.event_date,
  eventTime: r.event_time,
  location: r.location,
  pinned: !!r.pinned,
  createdAt: r.created_at,
});

const toFaq = (r) => ({
  id: r.id,
  topic: r.topic,
  question: r.question,
  answer: r.answer,
  position: r.position,
  updatedAt: day(r.updated_at),
});

const kw = (g) => (Array.isArray(g.keywords) ? g.keywords.join(',') : g.keywords || '');

const toCollector = (r) => ({
  id: r.id, name: r.name, code: r.code, active: !!r.active,
  createdAt: r.created_at, lastSeen: r.last_seen || null,
});

const toCheck = (r) => ({
  id: r.id, binId: r.bin_id, block: r.block, stream: r.stream,
  collectorId: r.collector_id, rating: r.rating, note: r.note || '',
  hasPhoto: r.photo !== undefined ? !!r.photo : undefined, createdAt: r.created_at,
});

const toWeight = (r) => ({
  id: r.id, block: r.block, stream: r.stream, kg: Number(r.kg),
  collectorId: r.collector_id, createdAt: r.created_at,
});

// Login codes a collector reads off a slip and types on a phone, so no 0/O or 1/I.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.randomFillSync(new Uint8Array(6)))
  .map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');

// Group unanswered questions so the admin sees each distinct question once.
function groupGaps(rows) {
  const map = new Map();
  for (const r of rows) {
    const k = r.text.toLowerCase();
    const cur = map.get(k);
    if (!cur) map.set(k, { id: r.id, text: r.text, times: 1, last: r.created_at, by: r.block && r.flat ? `${r.block}-${r.flat}` : null });
    else cur.times += 1;
  }
  return [...map.values()].sort((a, b) => b.times - a.times || (a.last < b.last ? 1 : -1)).slice(0, 8);
}

// ---------- Supabase (production) ----------
function supabaseStore(url, key) {
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const count = async (table) => {
    const { count: c, error } = await sb.from(table).select('id', { count: 'exact', head: true }).eq('society', SOCIETY);
    if (error) throw new Error(error.message);
    return c ?? 0;
  };

  return {
    kind: 'supabase',
    async listGuidelines() {
      return ok(await sb.from('guidelines').select('*').eq('society', SOCIETY).order('category').order('question')).map(toGuideline);
    },
    async createGuideline(g) {
      const id = `g-${Date.now().toString(36)}`;
      return toGuideline(ok(await sb.from('guidelines').insert({ id, society: SOCIETY, category: g.category, question: g.question, answer: g.answer, keywords: kw(g), source: g.source, updated_at: iso() }).select().single()));
    },
    async updateGuideline(id, g) {
      const rows = ok(await sb.from('guidelines').update({ category: g.category, question: g.question, answer: g.answer, keywords: kw(g), source: g.source, updated_at: iso() }).eq('id', id).eq('society', SOCIETY).select());
      return rows[0] ? toGuideline(rows[0]) : null;
    },
    async deleteGuideline(id) {
      return ok(await sb.from('guidelines').delete().eq('id', id).eq('society', SOCIETY).select('id')).length > 0;
    },

    async listAnnouncements() {
      return ok(await sb.from('announcements').select('*').eq('society', SOCIETY).order('pinned', { ascending: false }).order('created_at', { ascending: false })).map(toAnnouncement);
    },
    async createAnnouncement(a) {
      return toAnnouncement(ok(await sb.from('announcements').insert({ society: SOCIETY, ...a }).select().single()));
    },
    async updateAnnouncement(id, a) {
      const rows = ok(await sb.from('announcements').update(a).eq('id', id).eq('society', SOCIETY).select());
      return rows[0] ? toAnnouncement(rows[0]) : null;
    },
    async deleteAnnouncement(id) {
      return ok(await sb.from('announcements').delete().eq('id', id).eq('society', SOCIETY).select('id')).length > 0;
    },

    async upsertResident(block, flat) {
      ok(await sb.from('residents').upsert({ society: SOCIETY, block, flat, last_seen: iso() }, { onConflict: 'society,block,flat' }));
    },
    async listResidents() {
      return ok(await sb.from('residents').select('block, flat, first_seen, last_seen').eq('society', SOCIETY).order('last_seen', { ascending: false }).limit(2000))
        .map((r) => ({ block: r.block, flat: r.flat, firstSeen: r.first_seen, lastSeen: r.last_seen }));
    },
    async logQuestion(q) {
      ok(await sb.from('questions').insert({ society: SOCIETY, text: q.text, grounded: q.grounded, block: q.block || null, flat: q.flat || null }));
    },
    async questionsSince(since) {
      return ok(await sb.from('questions').select('created_at, grounded').eq('society', SOCIETY).gte('created_at', since).limit(5000));
    },
    async openGaps() {
      return groupGaps(ok(await sb.from('questions').select('id, text, created_at, block, flat').eq('society', SOCIETY).eq('grounded', false).eq('resolved', false).order('created_at', { ascending: false }).limit(1000)));
    },
    async resolveGaps(text) {
      const rows = ok(await sb.from('questions').select('id, text').eq('society', SOCIETY).eq('grounded', false).eq('resolved', false).limit(1000));
      const ids = rows.filter((r) => r.text.toLowerCase() === text.toLowerCase()).map((r) => r.id);
      if (ids.length) ok(await sb.from('questions').update({ resolved: true }).in('id', ids));
    },
    async listFaqs() {
      return ok(await sb.from('faqs').select('*').eq('society', SOCIETY).order('position').order('created_at')).map(toFaq);
    },
    async createFaq(f) {
      const last = ok(await sb.from('faqs').select('position').eq('society', SOCIETY).order('position', { ascending: false }).limit(1));
      const row = { id: `f-${Date.now().toString(36)}`, society: SOCIETY, position: (last[0]?.position ?? 0) + 10, topic: f.topic, question: f.question, answer: f.answer, updated_at: iso() };
      return toFaq(ok(await sb.from('faqs').insert(row).select().single()));
    },
    async updateFaq(id, f) {
      const rows = ok(await sb.from('faqs').update({ topic: f.topic, question: f.question, answer: f.answer, updated_at: iso() }).eq('id', id).eq('society', SOCIETY).select());
      return rows[0] ? toFaq(rows[0]) : null;
    },
    async deleteFaq(id) {
      return ok(await sb.from('faqs').delete().eq('id', id).eq('society', SOCIETY).select('id')).length > 0;
    },
    // ---------- photo scans ----------
    async logScan(s) {
      const row = ok(await sb.from('scans').insert({
        society: SOCIETY, item: s.item || '', predicted: s.predicted || null,
        confidence: s.confidence ?? null, bin: s.bin, source: s.source,
        block: s.block || null, flat: s.flat || null,
      }).select('id').single());
      return { id: row.id };
    },
    async correctScan(id, bin) {
      return ok(await sb.from('scans').update({ corrected_to: bin }).eq('id', id).eq('society', SOCIETY).select('id')).length > 0;
    },
    async scansSince(since) {
      return ok(await sb.from('scans').select('created_at, bin, source, confidence, predicted, corrected_to')
        .eq('society', SOCIETY).gte('created_at', since).limit(5000));
    },

    // ---------- collectors ----------
    async findCollector(code) {
      const rows = ok(await sb.from('collectors').select('*').eq('society', SOCIETY).eq('code', code).eq('active', true).limit(1));
      if (!rows[0]) return null;
      ok(await sb.from('collectors').update({ last_seen: iso() }).eq('id', rows[0].id));
      return toCollector(rows[0]);
    },
    async getCollector(id) {
      const rows = ok(await sb.from('collectors').select('*').eq('society', SOCIETY).eq('id', id).eq('active', true).limit(1));
      return rows[0] ? toCollector(rows[0]) : null;
    },
    async listCollectors() {
      return ok(await sb.from('collectors').select('*').eq('society', SOCIETY).order('created_at')).map(toCollector);
    },
    async createCollector(name) {
      const row = { id: `c-${Date.now().toString(36)}`, society: SOCIETY, name, code: newCode(), active: true };
      return toCollector(ok(await sb.from('collectors').insert(row).select().single()));
    },
    async setCollectorActive(id, active) {
      const rows = ok(await sb.from('collectors').update({ active }).eq('id', id).eq('society', SOCIETY).select());
      return rows[0] ? toCollector(rows[0]) : null;
    },

    // ---------- bin checks and weights ----------
    async logBinCheck(c) {
      return toCheck(ok(await sb.from('bin_checks').insert({
        society: SOCIETY, bin_id: c.binId, block: c.block, stream: c.stream,
        collector_id: c.collectorId, rating: c.rating, note: c.note || '', photo: c.photo || null,
      }).select().single()));
    },
    async checksSince(since) {
      return ok(await sb.from('bin_checks').select('id, bin_id, block, stream, collector_id, rating, note, created_at')
        .eq('society', SOCIETY).gte('created_at', since).order('created_at', { ascending: false }).limit(2000)).map(toCheck);
    },
    async checkPhoto(id) {
      const rows = ok(await sb.from('bin_checks').select('photo').eq('society', SOCIETY).eq('id', id).limit(1));
      return rows[0]?.photo || null;
    },
    async logWeight(w) {
      return toWeight(ok(await sb.from('bin_weights').insert({
        society: SOCIETY, block: w.block, stream: w.stream, kg: w.kg, collector_id: w.collectorId,
      }).select().single()));
    },
    async weightsSince(since) {
      return ok(await sb.from('bin_weights').select('id, block, stream, kg, collector_id, created_at')
        .eq('society', SOCIETY).gte('created_at', since).order('created_at', { ascending: false }).limit(2000)).map(toWeight);
    },

    async counts() {
      const [guidelines, announcements, residents] = await Promise.all([count('guidelines'), count('announcements'), count('residents')]);
      return { guidelines, announcements, residents };
    },
  };
}

// ---------- In-memory (local development without Supabase) ----------
function memoryStore() {
  const seed = JSON.parse(fs.readFileSync(path.join(here, 'seed-guidelines.json'), 'utf8'));
  const guidelines = seed.map((g) => ({ id: g.id, category: g.category, question: g.question, answer: g.answer, keywords: (g.keywords || []).join(','), source: g.source, updated_at: g.updatedAt }));
  const faqs = JSON.parse(fs.readFileSync(path.join(here, 'seed-faqs.json'), 'utf8')).map((f, i) => ({ ...f, position: (i + 1) * 10, updated_at: iso() }));
  const announcements = [];
  const residents = new Map();
  const questions = [];
  const scans = [];
  const checks = [];
  const weights = [];
  // A fixed code so `npm run test:local` can sign in to the collector app
  // without a database. Production codes are random (see newCode).
  const collectors = [{ id: 'c-demo', name: 'Ravi (test)', code: 'TEST01', active: true, created_at: iso(), last_seen: null }];
  let aid = 1, qid = 1, sid = 1, kid = 1, wid = 1;

  return {
    kind: 'memory',
    async listGuidelines() { return guidelines.map(toGuideline).sort((a, b) => a.category.localeCompare(b.category) || a.question.localeCompare(b.question)); },
    async createGuideline(g) {
      const row = { id: `g-${Date.now().toString(36)}`, category: g.category, question: g.question, answer: g.answer, keywords: kw(g), source: g.source, updated_at: iso() };
      guidelines.push(row); return toGuideline(row);
    },
    async updateGuideline(id, g) {
      const row = guidelines.find((r) => r.id === id); if (!row) return null;
      Object.assign(row, { category: g.category, question: g.question, answer: g.answer, keywords: kw(g), source: g.source, updated_at: iso() });
      return toGuideline(row);
    },
    async deleteGuideline(id) { const i = guidelines.findIndex((r) => r.id === id); if (i < 0) return false; guidelines.splice(i, 1); return true; },

    async listAnnouncements() { return announcements.map(toAnnouncement).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.createdAt < b.createdAt ? 1 : -1)); },
    async createAnnouncement(a) { const row = { id: aid++, created_at: iso(), ...a }; announcements.push(row); return toAnnouncement(row); },
    async updateAnnouncement(id, a) { const row = announcements.find((r) => r.id === Number(id)); if (!row) return null; Object.assign(row, a); return toAnnouncement(row); },
    async deleteAnnouncement(id) { const i = announcements.findIndex((r) => r.id === Number(id)); if (i < 0) return false; announcements.splice(i, 1); return true; },

    async upsertResident(block, flat) {
      const k = `${block}|${flat}`, now = iso();
      residents.set(k, { block, flat, first_seen: residents.get(k)?.first_seen || now, last_seen: now });
    },
    async listResidents() {
      return [...residents.values()].map((r) => ({ block: r.block, flat: r.flat, firstSeen: r.first_seen, lastSeen: r.last_seen })).sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : -1));
    },
    async logQuestion(q) { questions.push({ id: qid++, text: q.text, grounded: q.grounded, resolved: false, block: q.block || null, flat: q.flat || null, created_at: iso() }); },
    async questionsSince(since) { return questions.filter((q) => q.created_at >= since).map(({ created_at, grounded }) => ({ created_at, grounded })); },
    async openGaps() { return groupGaps(questions.filter((q) => !q.grounded && !q.resolved).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))); },
    async resolveGaps(text) { for (const q of questions) if (q.text.toLowerCase() === text.toLowerCase()) q.resolved = true; },
    async listFaqs() { return [...faqs].sort((a, b) => a.position - b.position).map(toFaq); },
    async createFaq(f) {
      const row = { id: `f-${Date.now().toString(36)}`, position: Math.max(0, ...faqs.map((x) => x.position)) + 10, topic: f.topic, question: f.question, answer: f.answer, updated_at: iso() };
      faqs.push(row); return toFaq(row);
    },
    async updateFaq(id, f) {
      const row = faqs.find((r) => r.id === id); if (!row) return null;
      Object.assign(row, { topic: f.topic, question: f.question, answer: f.answer, updated_at: iso() });
      return toFaq(row);
    },
    async deleteFaq(id) { const i = faqs.findIndex((r) => r.id === id); if (i < 0) return false; faqs.splice(i, 1); return true; },
    // ---------- photo scans ----------
    async logScan(s) {
      const row = { id: sid++, item: s.item || '', predicted: s.predicted || null, confidence: s.confidence ?? null,
        bin: s.bin, source: s.source, corrected_to: null, block: s.block || null, flat: s.flat || null, created_at: iso() };
      scans.push(row);
      return { id: row.id };
    },
    async correctScan(id, bin) {
      const row = scans.find((r) => r.id === Number(id));
      if (!row) return false;
      row.corrected_to = bin;
      return true;
    },
    async scansSince(since) {
      return scans.filter((s) => s.created_at >= since)
        .map(({ created_at, bin, source, confidence, predicted, corrected_to }) => ({ created_at, bin, source, confidence, predicted, corrected_to }));
    },

    // ---------- collectors ----------
    async findCollector(code) {
      const row = collectors.find((c) => c.code === code && c.active);
      if (!row) return null;
      row.last_seen = iso();
      return toCollector(row);
    },
    async getCollector(id) {
      const row = collectors.find((c) => c.id === id && c.active);
      return row ? toCollector(row) : null;
    },
    async listCollectors() { return collectors.map(toCollector); },
    async createCollector(name) {
      const row = { id: `c-${Date.now().toString(36)}-${collectors.length}`, name, code: newCode(), active: true, created_at: iso(), last_seen: null };
      collectors.push(row);
      return toCollector(row);
    },
    async setCollectorActive(id, active) {
      const row = collectors.find((c) => c.id === id);
      if (!row) return null;
      row.active = active;
      return toCollector(row);
    },

    // ---------- bin checks and weights ----------
    async logBinCheck(c) {
      const row = { id: kid++, bin_id: c.binId, block: c.block, stream: c.stream, collector_id: c.collectorId,
        rating: c.rating, note: c.note || '', photo: c.photo || null, created_at: iso() };
      checks.push(row);
      return toCheck(row);
    },
    async checksSince(since) {
      return checks.filter((c) => c.created_at >= since).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map(toCheck);
    },
    async checkPhoto(id) { return checks.find((c) => c.id === Number(id))?.photo || null; },
    async logWeight(w) {
      const row = { id: wid++, block: w.block, stream: w.stream, kg: w.kg, collector_id: w.collectorId, created_at: iso() };
      weights.push(row);
      return toWeight(row);
    },
    async weightsSince(since) {
      return weights.filter((w) => w.created_at >= since).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map(toWeight);
    },

    async counts() { return { guidelines: guidelines.length, announcements: announcements.length, residents: residents.size }; },
  };
}

let cached;
export function getStore() {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (process.argv.includes('--memory')) { console.warn('Test mode: using an in-memory store, the live database is not touched'); cached = memoryStore(); }
  else if (url && key) cached = supabaseStore(url, key);
  else if (process.env.VERCEL) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY are not set on the server');
  else { console.warn('Supabase env not set: using an in-memory store (data resets on restart)'); cached = memoryStore(); }
  return cached;
}
