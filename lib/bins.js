// The physical bins on a collector's round.
//
// Every block has the same three bins, so the set is derived from the block
// list rather than kept in a table: there is nothing to seed, nothing to drift,
// and a bin's id is stable enough to print on a QR sticker that outlives the
// database. Hazardous waste is handed over in person and has no bin.

export const STREAMS = ['wet', 'dry', 'reject'];

export const STREAM_LABEL = { wet: 'Wet waste', dry: 'Dry waste', reject: 'Reject waste' };
export const STREAM_COLOUR = { wet: 'Green bin', dry: 'Dry waste bag or bin', reject: 'Red bin' };

export const binId = (block, stream) => `bin-${block}-${stream}`;

/** The text printed into a bin's QR sticker. */
export const qrPayload = (block, stream) => `segregate:${binId(block, stream)}`;

/** Parse a scanned QR back to a bin, or null if it isn't one of ours. */
export function parseQr(text, blocks) {
  const raw = String(text || '').trim();
  const m = /^(?:segregate:)?bin-(.+)-(wet|dry|reject)$/.exec(raw);
  if (!m) return null;
  const [, block, stream] = m;
  if (!blocks.includes(block)) return null;
  return { id: binId(block, stream), block, stream };
}

/** Every bin in the society, grouped flat: 3 per block. */
export function allBins(blocks) {
  return blocks.flatMap((block) =>
    STREAMS.map((stream) => ({
      id: binId(block, stream),
      block,
      stream,
      label: STREAM_LABEL[stream],
      where: STREAM_COLOUR[stream],
      qr: qrPayload(block, stream),
    })),
  );
}
