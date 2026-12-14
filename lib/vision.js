import { Groq } from 'groq-sdk';
import { cleanCard } from './ask.js';
import { SOCIETY_NAME } from './store.js';

// Set GROQ_VISION_MODEL if Groq's multimodal line-up changes; the /api/vision
// route reports plainly when no vision model is reachable rather than guessing.
const MODEL = process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b';
const MAX_ENTRY_CHARS = 700;
const STREAM_CATEGORIES = ['Wet waste', 'Dry waste', 'Reject waste', 'Hazardous waste'];

const SYSTEM = `You are Bin-Buddy, helping a resident of ${SOCIETY_NAME} who has photographed something they want to throw away.
The CONTEXT is ${SOCIETY_NAME}'s own waste guidelines. Take every rule from it and never invent rules, times, fees, places or phone numbers.

Waste streams:
- wet: organic waste, green bin or any bin with a green mark
- dry: any reusable bag or bin
- reject: sanitary and reject waste, red bin or any bin with a red mark
- hazardous: handed over separately, never in a bin

Look at the photo and work out what the main object is. An on-device classifier has already had a go; its guesses are given to you as A HINT ONLY. Trust your own eyes over the hint, and say so by naming what you actually see.

Decide what the object is made of, because that is what sets the stream: a shampoo bottle is a plastic bottle, an atta packet is a plastic packet, a Swiggy container is a food delivery box of plastic, cardboard or foil. A soiled item stays in its stream unless the context says otherwise for that item; ask them to rinse or wipe it.
Sounding similar is not enough: a mattress is not fabric waste, a sofa is not wooden chips, a dead animal is not pet waste. Large items, furniture, appliances and animals are covered only if the context names them.

Tone: warm, calm and respectful. Give the answer first. Never scold or blame, and avoid "wrong", "incorrect" and "violation". Use "please" for instructions. No emojis.
The rules are not optional, so state them plainly and never water them down.

Reply with one JSON object and nothing else.

If you can see what the object is and the context covers that kind of thing:
{"type":"bin","item":"<what you see, in two or three everyday words>","counts_as":"<the usual name for this kind of thing, if different from item, else empty>","bin":"wet|dry|reject|hazardous","variants":[],"say":"<one friendly sentence, such as: That plastic bottle goes in your dry waste.>","tips":["<a handling step the context gives for this item or its stream>"],"confidence":<0 to 1, how sure you are of the object>,"sources":["<id>"]}
Fill "variants" only when the context itself names a different stream for a different condition, for example [{"when":"if clean and dry","bin":"dry"},{"when":"if soiled","bin":"reject"}]. Never hide a different stream in "say" or "tips".

If the photo is too dark, too blurry or too far away to tell what the object is:
{"type":"unclear","reason":"<one short, kind sentence saying what would help, such as: Could you move a little closer?>"}

If the photo is not of something being thrown away at all:
{"type":"not_waste","saw":"<two or three words for what it actually shows>"}

If you can see the object clearly but nothing in the context is the same kind of thing:
{"type":"not_covered","item":"<what you see, in two or three everyday words>"}`;

/** The main list for each stream: enough for the model to place an unusual item. */
function streamLists(entries) {
  return STREAM_CATEGORIES
    .map((c) => entries.filter((e) => e.category === c).sort((a, b) => b.answer.length - a.answer.length)[0])
    .filter(Boolean);
}

export const visionConfigured = () => !!process.env.GROQ_API_KEY;

/**
 * Identify what is in a photo and say which bin it belongs in.
 * @param {string} imageDataUrl a data: URL holding a JPEG or PNG
 * @param {Array} entries the society's guidelines and FAQs
 * @param {Array<{label: string, confidence: number}>} hints the on-device classifier's top guesses
 */
export async function identifyPhoto(imageDataUrl, entries, hints = []) {
  if (!visionConfigured()) return { kind: 'unavailable' };

  const candidates = streamLists(entries);
  if (!candidates.length) return { kind: 'unavailable' };

  const ctx = candidates
    .map((e) => `[${e.id}] Q: ${e.question}\nA: ${e.answer.slice(0, MAX_ENTRY_CHARS)}`)
    .join('\n\n');
  const hintLine = hints.length
    ? hints.map((h) => `${h.label} (${Math.round(h.confidence * 100)}%)`).join(', ')
    : 'none';

  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0, timeout: 20000 });
  const out = await groq.chat.completions.create({
    model: MODEL,
    temperature: 0.2,
    max_completion_tokens: 700,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: [
          { type: 'text', text: `CONTEXT:\n${ctx}\n\nON-DEVICE CLASSIFIER HINT: ${hintLine}\n\nWhich bin does the object in this photo go in?` },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      },
    ],
  });

  const raw = JSON.parse(out.choices[0]?.message?.content || '{}');
  const tokens = out.usage?.total_tokens;

  if (raw.type === 'unclear') {
    return { kind: 'unclear', reason: String(raw.reason || '').slice(0, 160), tokens };
  }
  if (raw.type === 'not_waste') {
    return { kind: 'not_waste', saw: String(raw.saw || '').slice(0, 60), tokens };
  }
  if (raw.type === 'not_covered') {
    return { kind: 'not_covered', item: String(raw.item || '').slice(0, 60), tokens };
  }

  // cleanCard drops anything malformed, so a bad card never reaches a resident.
  const card = cleanCard(raw);
  if (!card) return { kind: 'unclear', reason: 'I could not make that out. Could you try another photo?', tokens };

  const cited = Array.isArray(raw.sources) ? raw.sources : [];
  const sources = candidates.filter((e) => cited.includes(e.id));
  const confidence = typeof raw.confidence === 'number' ? Math.min(Math.max(raw.confidence, 0), 1) : null;
  return { kind: 'bin', card, confidence, sources: sources.length ? sources : [candidates[0]], tokens };
}
