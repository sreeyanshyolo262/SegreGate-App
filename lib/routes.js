import { Router, json } from 'express';
import crypto from 'node:crypto';
import { getStore, SOCIETY_NAME } from './store.js';
import { answerQuestion, lastUpdated } from './ask.js';
import { buildChecks, isMissedCollection, TICKET_CATEGORY } from './troubleshoot.js';
import { identifyPhoto, visionConfigured } from './vision.js';
import { allBins, parseQr, STREAMS } from './bins.js';

const router = Router();
const CATEGORIES = ['Wet waste', 'Dry waste', 'Reject waste', 'Hazardous waste', 'E-waste', 'Pickup', 'General'];
const TYPES = ['notice', 'event', 'challenge'];
const FAQ_TOPICS = ['Rules', 'Bins & liners', 'Special cases', 'Collection', 'Help', 'Why it matters'];
export const BLOCKS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'Villows'];

const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bad = (res, msg) => res.status(400).json({ error: msg });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(`${req.method} ${req.path}:`, e);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

// ---------- admin auth (shared password sent as a header) ----------
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || (process.env.VERCEL ? '' : 'admin123');
if (!process.env.ADMIN_PASSWORD && !process.env.VERCEL) console.warn('ADMIN_PASSWORD not set, using the dev default "admin123"');

function sameSecret(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function admin(req, res, next) {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'ADMIN_PASSWORD is not configured on the server' });
  if (!sameSecret(req.get('x-admin-key') || '', ADMIN_PASSWORD)) return res.status(401).json({ error: 'Admin login required' });
  next();
}

// ---------- tiny per-instance rate limit for the public endpoints ----------
const hits = new Map();
function limit(max, windowMs) {
  return (req, res, next) => {
    const ip = (req.get('x-forwarded-for') || req.ip || 'x').split(',')[0].trim();
    const now = Date.now();
    const arr = (hits.get(ip + req.path) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    arr.push(now); hits.set(ip + req.path, arr);
    if (hits.size > 5000) hits.clear();
    next();
  };
}

router.get('/health', (_req, res) => res.json({ ok: true, society: SOCIETY_NAME }));

router.post('/admin/login', limit(10, 60_000), (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'ADMIN_PASSWORD is not configured on the server' });
  if (!sameSecret(str(req.body?.password), ADMIN_PASSWORD)) return res.status(401).json({ error: 'Wrong password' });
  res.json({ ok: true, society: SOCIETY_NAME });
});

// ---------- residents (no password: block + flat) ----------
router.post('/residents/login', limit(20, 60_000), wrap(async (req, res) => {
  const block = str(req.body?.block, 20), flat = str(req.body?.flat, 10);
  if (!BLOCKS.includes(block)) return bad(res, 'Pick your block');
  if (!/^[0-9]{1,5}$/.test(flat)) return bad(res, 'Enter your flat number, like 1601');
  await getStore().upsertResident(block, flat);
  res.json({ ok: true, block, flat, society: SOCIETY_NAME });
}));

// ---------- guidelines ----------
router.get('/guidelines', wrap(async (_req, res) => res.json(await getStore().listGuidelines())));

function readGuideline(body) {
  const g = {
    category: str(body.category, 40),
    question: str(body.question, 300),
    answer: str(body.answer, 2000),
    keywords: Array.isArray(body.keywords) ? body.keywords.map((k) => str(k, 40)).filter(Boolean).join(',') : str(body.keywords, 300),
    source: str(body.source, 120) || 'Society waste guidelines',
  };
  if (!CATEGORIES.includes(g.category)) return { error: 'Pick a valid category' };
  if (!g.question) return { error: 'Question is required' };
  if (!g.answer) return { error: 'Answer is required' };
  return { g };
}

router.post('/guidelines', admin, wrap(async (req, res) => {
  const { g, error } = readGuideline(req.body || {});
  if (error) return bad(res, error);
  res.status(201).json(await getStore().createGuideline(g));
}));
router.put('/guidelines/:id', admin, wrap(async (req, res) => {
  const { g, error } = readGuideline(req.body || {});
  if (error) return bad(res, error);
  const row = await getStore().updateGuideline(req.params.id, g);
  row ? res.json(row) : res.status(404).json({ error: 'Not found' });
}));
router.delete('/guidelines/:id', admin, wrap(async (req, res) => {
  (await getStore().deleteGuideline(req.params.id)) ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

// ---------- announcements & events ----------
router.get('/announcements', wrap(async (_req, res) => res.json(await getStore().listAnnouncements())));

function readAnnouncement(body) {
  const a = {
    type: str(body.type, 20),
    title: str(body.title, 140),
    body: str(body.body, 1500),
    event_date: str(body.eventDate, 10) || null,
    event_time: str(body.eventTime, 40) || null,
    location: str(body.location, 120) || null,
    pinned: !!body.pinned,
  };
  if (!TYPES.includes(a.type)) return { error: 'Pick a valid type' };
  if (!a.title) return { error: 'Title is required' };
  if (a.type === 'event' && !/^\d{4}-\d{2}-\d{2}$/.test(a.event_date || '')) return { error: 'Events need a date' };
  if (a.type !== 'event') { a.event_date = null; a.event_time = null; a.location = null; }
  return { a };
}

router.post('/announcements', admin, wrap(async (req, res) => {
  const { a, error } = readAnnouncement(req.body || {});
  if (error) return bad(res, error);
  res.status(201).json(await getStore().createAnnouncement(a));
}));
router.put('/announcements/:id', admin, wrap(async (req, res) => {
  const { a, error } = readAnnouncement(req.body || {});
  if (error) return bad(res, error);
  const row = await getStore().updateAnnouncement(req.params.id, a);
  row ? res.json(row) : res.status(404).json({ error: 'Not found' });
}));
router.delete('/announcements/:id', admin, wrap(async (req, res) => {
  (await getStore().deleteAnnouncement(req.params.id)) ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

// ---------- FAQs ----------
router.get('/faqs', wrap(async (_req, res) => res.json(await getStore().listFaqs())));

function readFaq(body) {
  const f = { topic: str(body.topic, 40), question: str(body.question, 300), answer: str(body.answer, 5000) };
  if (!FAQ_TOPICS.includes(f.topic)) return { error: 'Pick a valid topic' };
  if (!f.question) return { error: 'Question is required' };
  if (!f.answer) return { error: 'Answer is required' };
  return { f };
}

router.post('/faqs', admin, wrap(async (req, res) => {
  const { f, error } = readFaq(req.body || {});
  if (error) return bad(res, error);
  res.status(201).json(await getStore().createFaq(f));
}));
router.put('/faqs/:id', admin, wrap(async (req, res) => {
  const { f, error } = readFaq(req.body || {});
  if (error) return bad(res, error);
  const row = await getStore().updateFaq(req.params.id, f);
  row ? res.json(row) : res.status(404).json({ error: 'Not found' });
}));
router.delete('/faqs/:id', admin, wrap(async (req, res) => {
  (await getStore().deleteFaq(req.params.id)) ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

// Everything the assistant may read. FAQs are extra: if they can't load, it still works from the guidelines.
async function knowledge(store) {
  const [guidelines, faqs] = await Promise.all([store.listGuidelines(), store.listFaqs().catch(() => [])]);
  const entries = [...guidelines, ...faqs.map((f) => ({ id: f.id, question: f.question, answer: f.answer, keywords: [], source: 'Ajmera Infinity FAQs', updatedAt: f.updatedAt, isFaq: true }))];
  return { entries, counts: { faqs: faqs.length, guidelines: guidelines.length } };
}
// Where an answer came from: the guidelines or the FAQs, and when that set last changed.
const sourceOf = (out, entries) => {
  const top = out.sources[0];
  return top ? { name: top.source, updatedAt: lastUpdated(entries.filter((e) => !e.isFaq === !top.isFaq)) } : null;
};
const residentOf = (body) => ({
  block: BLOCKS.includes(str(body?.block, 20)) ? str(body?.block, 20) : null,
  flat: /^[0-9]{1,5}$/.test(str(body?.flat, 10)) ? str(body?.flat, 10) : null,
});

// ---------- report a problem: find what applies, then walk the resident through it ----------
router.post('/troubleshoot', limit(10, 60_000), wrap(async (req, res) => {
  const problem = str(req.body?.problem, 300);
  if (!problem) return bad(res, 'Tell me what went wrong');
  const store = getStore();
  const { entries, counts } = await knowledge(store);
  const { block, flat } = residentOf(req.body);

  if (await isMissedCollection(problem)) {
    const { consulted, checks } = await buildChecks(problem, entries);
    await store.logQuestion({ text: problem, grounded: true, block, flat });
    return res.json({ kind: 'missed', counts, consulted, checks, category: TICKET_CATEGORY });
  }

  const out = await answerQuestion(problem, entries);
  if (!out.unavailable) await store.logQuestion({ text: problem, grounded: out.grounded, block, flat });
  res.json({
    kind: 'answer',
    counts,
    consulted: out.sources.slice(0, 4).map((e) => ({ title: e.question, type: e.isFaq ? 'FAQ' : 'Guideline' })),
    answer: out.answer,
    card: out.card,
    grounded: out.grounded,
    unavailable: !!out.unavailable,
    source: sourceOf(out, entries),
  });
}));

// ---------- the assistant: retrieve from the live guidelines, then answer ----------
router.post('/ask', limit(15, 60_000), wrap(async (req, res) => {
  const question = str(req.body?.question, 300);
  if (!question) return bad(res, 'Ask a question');
  const { block, flat } = residentOf(req.body);

  const store = getStore();
  const { entries } = await knowledge(store);
  const out = await answerQuestion(question, entries);
  if (!out.unavailable) await store.logQuestion({ text: question, grounded: out.grounded, block, flat });

  const pick = (e) => ({ id: e.id, question: e.question });
  res.json({
    grounded: out.grounded,
    ai: out.ai,
    unavailable: !!out.unavailable,
    isItem: !!out.isItem,
    answer: out.answer,
    card: out.card,
    source: sourceOf(out, entries),
    related: out.related.map(pick),
  });
}));

// ---------- admin dashboard ----------
router.get('/admin/stats', admin, wrap(async (_req, res) => {
  const store = getStore();
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const [counts, recent, gapList] = await Promise.all([store.counts(), store.questionsSince(since), store.openGaps()]);

  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    const rows = recent.filter((q) => q.created_at.slice(0, 10) === d);
    days.push({ date: d, asked: rows.length, answered: rows.filter((q) => q.grounded).length });
  }
  res.json({
    guidelines: counts.guidelines,
    announcements: counts.announcements,
    residents: counts.residents,
    questionsWeek: recent.length,
    answeredWeek: recent.filter((q) => q.grounded).length,
    gaps: gapList.length,
    days,
    gapList,
  });
}));

router.get('/admin/residents', admin, wrap(async (_req, res) => res.json(await getStore().listResidents())));

// ============================================================================
// Photo scan: an on-device model answers first, the vision model picks up the
// rest. Both end in the same card shape the assistant already returns.
// ============================================================================

const BINS = ['wet', 'dry', 'reject', 'hazardous'];
const photoJson = json({ limit: '900kb' });
// A data URL for a JPEG or PNG, and nothing else: no http(s), no svg, no gif.
const DATA_URL = /^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_IMAGE_BYTES = 600 * 1024;

function readImage(body) {
  const image = typeof body?.image === 'string' ? body.image.trim() : '';
  if (!image) return { error: 'Send a photo' };
  if (!DATA_URL.test(image)) return { error: 'That image format is not supported' };
  // base64 is 4 chars per 3 bytes; check the decoded size, not the string length.
  const b64 = image.slice(image.indexOf(',') + 1);
  if (Math.floor(b64.length * 3 / 4) > MAX_IMAGE_BYTES) return { error: 'That photo is too large' };
  return { image };
}

router.post('/vision', photoJson, limit(8, 60_000), wrap(async (req, res) => {
  if (!visionConfigured()) return res.status(503).json({ kind: 'unavailable' });
  const { image, error } = readImage(req.body || {});
  if (error) return bad(res, error);

  const hints = (Array.isArray(req.body?.hints) ? req.body.hints : [])
    .slice(0, 3)
    .map((h) => ({ label: str(h?.label, 40), confidence: Number(h?.confidence) }))
    .filter((h) => h.label && Number.isFinite(h.confidence) && h.confidence >= 0 && h.confidence <= 1);

  const store = getStore();
  const { entries } = await knowledge(store);
  const { block, flat } = residentOf(req.body);

  let out;
  try {
    out = await identifyPhoto(image, entries, hints);
  } catch (e) {
    console.error('vision error:', e.message);
    return res.status(503).json({ kind: 'unavailable' });
  }

  let scanId = null;
  if (out.kind === 'bin') {
    ({ id: scanId } = await store.logScan({
      item: out.card.item, predicted: hints[0]?.label || null,
      confidence: out.confidence, bin: out.card.bin, source: 'vision', block, flat,
    }));
  } else if (out.kind === 'not_covered') {
    // An item the guidelines don't cover is a gap the committee should see.
    await store.logQuestion({ text: `[photo] ${out.item}`, grounded: false, block, flat });
  }

  res.json({
    kind: out.kind,
    scanId,
    card: out.card || null,
    confidence: out.confidence ?? null,
    item: out.item || null,
    reason: out.reason || null,
    saw: out.saw || null,
    source: out.sources?.[0] ? { name: out.sources[0].source, updatedAt: lastUpdated(entries.filter((e) => !e.isFaq)) } : null,
  });
}));

// The on-device model answered without help: record it so the admin can see how
// often that happens, and so a correction has something to attach to.
router.post('/scans', limit(30, 60_000), wrap(async (req, res) => {
  const bin = str(req.body?.bin, 20);
  if (!BINS.includes(bin)) return bad(res, 'Unknown bin');
  const confidence = Number(req.body?.confidence);
  const { block, flat } = residentOf(req.body);
  const out = await getStore().logScan({
    item: str(req.body?.item, 60),
    predicted: str(req.body?.predicted, 40) || null,
    confidence: Number.isFinite(confidence) && confidence >= 0 && confidence <= 1 ? confidence : null,
    bin, source: 'device', block, flat,
  });
  res.status(201).json(out);
}));

// "That's not right" from a resident. These corrections are the training signal
// for the next version of the model, so they are kept apart from the guess.
router.post('/scans/:id/correct', limit(30, 60_000), wrap(async (req, res) => {
  const bin = str(req.body?.bin, 20);
  if (!BINS.includes(bin)) return bad(res, 'Pick a bin');
  const ok = await getStore().correctScan(req.params.id, bin);
  ok ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
}));

router.post('/admin/questions/resolve', admin, wrap(async (req, res) => {
  const text = str(req.body?.text, 300);
  if (!text) return bad(res, 'text required');
  await getStore().resolveGaps(text);
  res.json({ ok: true });
}));

// ============================================================================
// Collector app
// ============================================================================

const RATINGS = ['clean', 'minor', 'major'];
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };

// Collectors sign in with a short code the admin issues. It travels on every
// request, like the resident's block and flat: no session to expire on a phone
// that lives in a basement, and the admin can revoke it by deactivating them.
// wrap() is for route handlers and never passes next, so this middleware
// catches its own failures rather than leaving the request hanging.
const collectorAuth = (req, res, next) => Promise.resolve((async () => {
  const code = str(req.get('x-collector-code') || '', 12).toUpperCase();
  if (!code) return res.status(401).json({ error: 'Sign in with your collector code' });
  const found = await getStore().findCollector(code);
  if (!found) return res.status(401).json({ error: 'That code is not recognised' });
  req.collector = found;
  next();
})()).catch((e) => {
  console.error(`${req.method} ${req.path} (collector auth):`, e);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

router.post('/collector/login', limit(10, 60_000), wrap(async (req, res) => {
  const code = str(req.body?.code, 12).toUpperCase();
  if (!code) return bad(res, 'Enter your code');
  const found = await getStore().findCollector(code);
  if (!found) return res.status(401).json({ error: 'That code is not recognised' });
  res.json({ id: found.id, name: found.name, code: found.code, society: SOCIETY_NAME });
}));

// The round: every bin, plus whether it has been checked today.
router.get('/collector/route', collectorAuth, wrap(async (req, res) => {
  const checks = await getStore().checksSince(startOfToday());
  const done = new Map(checks.map((c) => [c.binId, c]));
  const bins = allBins(BLOCKS).map((b) => {
    const c = done.get(b.id);
    return { ...b, checked: !!c, rating: c?.rating ?? null, checkedAt: c?.createdAt ?? null };
  });
  res.json({
    collector: { id: req.collector.id, name: req.collector.name },
    blocks: BLOCKS,
    bins,
    done: done.size,
    total: bins.length,
  });
}));

// Turn a scanned QR into the bin it names, so the app can open that bin's card.
router.post('/collector/scan', collectorAuth, wrap(async (req, res) => {
  const bin = parseQr(str(req.body?.text, 120), BLOCKS);
  if (!bin) return bad(res, "That doesn't look like a SegreGate bin code");
  res.json(bin);
}));

router.post('/collector/checks', photoJson, collectorAuth, limit(60, 60_000), wrap(async (req, res) => {
  const block = str(req.body?.block, 20);
  const stream = str(req.body?.stream, 10);
  const rating = str(req.body?.rating, 10);
  if (!BLOCKS.includes(block)) return bad(res, 'Pick a block');
  if (!STREAMS.includes(stream)) return bad(res, 'Pick a bin');
  if (!RATINGS.includes(rating)) return bad(res, 'Rate the bin');

  // A photo is evidence for a contaminated bin. A clean bin needs none, and
  // storing one anyway would fill the database with pictures of empty bins.
  let photo = null;
  if (rating !== 'clean' && req.body?.image) {
    const img = readImage(req.body);
    if (img.error) return bad(res, img.error);
    photo = img.image;
  }

  const check = await getStore().logBinCheck({
    binId: `bin-${block}-${stream}`, block, stream,
    collectorId: req.collector.id, rating, note: str(req.body?.note, 200), photo,
  });
  res.status(201).json(check);
}));

router.post('/collector/weights', collectorAuth, limit(60, 60_000), wrap(async (req, res) => {
  const block = str(req.body?.block, 20);
  const stream = str(req.body?.stream, 10);
  const kg = Number(req.body?.kg);
  if (!BLOCKS.includes(block)) return bad(res, 'Pick a block');
  if (!STREAMS.includes(stream)) return bad(res, 'Pick a bin');
  if (!Number.isFinite(kg) || kg < 0 || kg > 999) return bad(res, 'Enter the weight in kg');
  res.status(201).json(await getStore().logWeight({ block, stream, kg: Math.round(kg * 100) / 100, collectorId: req.collector.id }));
}));

router.get('/collector/today', collectorAuth, wrap(async (_req, res) => {
  const store = getStore();
  const since = startOfToday();
  const [checks, weights] = await Promise.all([store.checksSince(since), store.weightsSince(since)]);
  const byRating = Object.fromEntries(RATINGS.map((r) => [r, checks.filter((c) => c.rating === r).length]));
  const byStream = Object.fromEntries(STREAMS.map((s) => [s, Math.round(weights.filter((w) => w.stream === s).reduce((t, w) => t + w.kg, 0) * 100) / 100]));
  res.json({ checks: checks.length, total: BLOCKS.length * STREAMS.length, byRating, kg: byStream, recent: checks.slice(0, 12) });
}));

// ---------- admin side of the collector app ----------

router.get('/admin/collectors', admin, wrap(async (_req, res) => res.json(await getStore().listCollectors())));

router.post('/admin/collectors', admin, wrap(async (req, res) => {
  const name = str(req.body?.name, 60);
  if (!name) return bad(res, 'Name is required');
  res.status(201).json(await getStore().createCollector(name));
}));

router.post('/admin/collectors/:id/active', admin, wrap(async (req, res) => {
  const row = await getStore().setCollectorActive(req.params.id, !!req.body?.active);
  row ? res.json(row) : res.status(404).json({ error: 'Not found' });
}));

// Every bin with the text for its QR sticker, so the committee can print them.
router.get('/admin/bins', admin, (_req, res) => res.json(allBins(BLOCKS)));

router.get('/admin/checks/:id/photo', admin, wrap(async (req, res) => {
  const photo = await getStore().checkPhoto(req.params.id);
  photo ? res.json({ photo }) : res.status(404).json({ error: 'No photo' });
}));

// Collection health: what the collectors found, and how the scanner performed.
router.get('/admin/collection', admin, wrap(async (_req, res) => {
  const store = getStore();
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const [checks, weights, scans] = await Promise.all([store.checksSince(since), store.weightsSince(since), store.scansSince(since)]);

  const rate = (rows) => (rows.length ? rows.filter((c) => c.rating !== 'clean').length / rows.length : null);
  const blocks = BLOCKS.map((b) => {
    const mine = checks.filter((c) => c.block === b);
    return {
      block: b,
      checks: mine.length,
      contamination: rate(mine),
      kg: Math.round(weights.filter((w) => w.block === b).reduce((t, w) => t + w.kg, 0) * 100) / 100,
    };
  }).filter((b) => b.checks || b.kg);

  const corrected = scans.filter((s) => s.corrected_to).length;
  res.json({
    days: 7,
    checks: checks.length,
    contamination: rate(checks),
    byRating: Object.fromEntries(RATINGS.map((r) => [r, checks.filter((c) => c.rating === r).length])),
    kg: Object.fromEntries(STREAMS.map((s) => [s, Math.round(weights.filter((w) => w.stream === s).reduce((t, w) => t + w.kg, 0) * 100) / 100])),
    blocks,
    scans: {
      total: scans.length,
      onDevice: scans.filter((s) => s.source === 'device').length,
      vision: scans.filter((s) => s.source === 'vision').length,
      corrected,
      accuracy: scans.length ? 1 - corrected / scans.length : null,
    },
  });
}));

export default router;
