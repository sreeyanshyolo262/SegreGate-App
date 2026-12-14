import { useRef, useState } from "react";
import { X, Camera, Trash2 } from "lucide-react";
import { api, RATINGS, RATING_INFO, STREAM_INFO, type Bin, type Rating } from "./api";
import { BinArt, RatingMark } from "./ui";

// Evidence photos are stored in the database, so they are kept small and only
// taken for bins that were actually contaminated.
const PHOTO_SIZE = 640;
const PHOTO_QUALITY = 0.6;

function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, PHOTO_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(img.src);
      if (!ctx) return reject(new Error("Canvas is unavailable"));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", PHOTO_QUALITY));
    };
    img.onerror = () => { URL.revokeObjectURL(img.src); reject(new Error("That file isn't an image I can read.")); };
    img.src = URL.createObjectURL(file);
  });
}

export default function CheckSheet({ bin, onDone, onClose }: { bin: Bin; onDone: () => void; onClose: () => void }) {
  const [rating, setRating] = useState<Rating | null>(null);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const info = STREAM_INFO[bin.stream];

  async function addPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    try { setPhoto(await shrink(f)); setErr(""); }
    catch (x) { setErr((x as Error).message); }
  }

  async function submit() {
    if (!rating) return setErr("Please rate the bin first.");
    setBusy(true);
    setErr("");
    try {
      await api.check({
        block: bin.block,
        stream: bin.stream,
        rating,
        note: note.trim().slice(0, 200),
        ...(rating !== "clean" && photo ? { image: photo } : {}),
      });
      onDone();
    } catch (x) {
      setErr((x as Error).message);
      setBusy(false);
    }
  }

  const where = bin.block === "Villows" ? "Villows" : `Block ${bin.block}`;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-ink/60" onClick={onClose}>
      <div className="mt-auto max-h-[94%] overflow-y-auto overscroll-contain rounded-t-[28px] border-t-2 border-ink bg-cream" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto w-full max-w-[460px] px-5 pb-8 pt-4">
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-ink/20" />

          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <BinArt stream={bin.stream} size={46} />
              <div className="min-w-0">
                <p className="font-display text-[22px] font-extrabold leading-tight">{where}</p>
                <p className="text-sm font-medium opacity-70">{info.label} · {info.where}</p>
              </div>
            </div>
            <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-ink/15 active:scale-95"><X size={18} /></button>
          </div>

          {bin.checked && bin.rating && (
            <p className="mt-3 rounded-xl bg-butter px-3.5 py-2 text-[13px] font-medium leading-snug">
              This bin was already rated {RATING_INFO[bin.rating].label.toLowerCase()} today. Saving again adds a second check.
            </p>
          )}

          <p className="mb-2 mt-5 font-display text-lg font-bold">How was it segregated?</p>
          <div className="grid grid-cols-3 gap-2.5">
            {RATINGS.map((r) => {
              const ri = RATING_INFO[r];
              const on = rating === r;
              return (
                <button key={r} onClick={() => { setRating(r); setErr(""); }}
                  className={`press card flex flex-col items-center gap-1 px-1 py-3 text-center ${on ? "bg-ink text-butter" : ri.tone}`}>
                  <span className={on ? "text-butter" : ""}><RatingMark rating={r} size={22} /></span>
                  <span className="font-display text-[15px] font-extrabold leading-tight">{ri.label}</span>
                  <span className="text-[11px] leading-tight opacity-75">{ri.help}</span>
                </button>
              );
            })}
          </div>

          {rating && rating !== "clean" && (
            <div className="rise mt-5">
              <p className="mb-2 font-display text-lg font-bold">Add a photo <span className="text-sm font-medium opacity-60">(optional)</span></p>
              {photo ? (
                <div className="relative">
                  <img src={photo} alt="The bin you photographed" className="aspect-[3/2] w-full rounded-[22px] border-2 border-ink object-cover" />
                  <button onClick={() => setPhoto(null)} aria-label="Remove the photo"
                    className="absolute right-2.5 top-2.5 grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-white active:scale-95"><Trash2 size={16} /></button>
                </div>
              ) : (
                <button onClick={() => file.current?.click()}
                  className="press card-soft flex w-full items-center justify-center gap-2 border-2 border-dashed border-ink/25 py-5 font-display text-[15px] font-bold opacity-75">
                  <Camera size={19} /> Take a photo of the bin
                </button>
              )}
              <input ref={file} type="file" accept="image/*" capture="environment" onChange={addPhoto} className="hidden" />
            </div>
          )}

          <p className="mb-2 mt-5 font-display text-lg font-bold">Anything to add? <span className="text-sm font-medium opacity-60">(optional)</span></p>
          <div className="card bg-white px-4 py-1">
            <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 200))} rows={2}
              placeholder="e.g. plastic bags mixed into the wet waste"
              className="w-full resize-none bg-transparent py-2.5 text-[15px] leading-snug outline-none placeholder:opacity-40" />
          </div>

          {err && <p className="rise mt-3 rounded-xl bg-blush px-4 py-2.5 text-sm font-medium">{err}</p>}

          <button onClick={submit} disabled={busy}
            className="press card mt-5 w-full bg-butter py-3.5 font-display text-lg font-extrabold disabled:opacity-60">
            {busy ? "Saving…" : "Save this check"}
          </button>
        </div>
      </div>
    </div>
  );
}
