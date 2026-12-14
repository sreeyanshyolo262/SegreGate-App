import { useState } from "react";
import { X, Scale } from "lucide-react";
import { api, STREAMS, STREAM_INFO, type Stream } from "./api";
import { BinArt } from "./ui";

export default function Weights({ blocks, onDone, onClose }: { blocks: string[]; onDone: () => void; onClose: () => void }) {
  const [block, setBlock] = useState<string | null>(null);
  const [stream, setStream] = useState<Stream | null>(null);
  const [kg, setKg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  async function submit() {
    const n = Number(kg);
    if (!block) return setErr("Pick the block first.");
    if (!stream) return setErr("Pick which bin this was.");
    if (!Number.isFinite(n) || n <= 0 || n > 999) return setErr("Enter the weight in kilograms, like 12.5");
    setBusy(true);
    setErr("");
    try {
      await api.weight({ block, stream, kg: n });
      setSaved(`${n} kg of ${STREAM_INFO[stream].label.toLowerCase()} logged for ${block === "Villows" ? "Villows" : `Block ${block}`}.`);
      setKg("");
      setStream(null);
      onDone();
    } catch (x) {
      setErr((x as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-ink/60" onClick={onClose}>
      <div className="mt-auto max-h-[94%] overflow-y-auto overscroll-contain rounded-t-[28px] border-t-2 border-ink bg-cream" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto w-full max-w-[460px] px-5 pb-8 pt-4">
          <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-ink/20" />

          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border-2 border-ink bg-butter"><Scale size={21} /></span>
              <div>
                <p className="font-display text-[22px] font-extrabold leading-tight">Log a weight</p>
                <p className="text-sm font-medium opacity-70">At handover, per block and bin</p>
              </div>
            </div>
            <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-ink/15 active:scale-95"><X size={18} /></button>
          </div>

          <p className="mb-2 mt-5 font-display text-lg font-bold">Which block?</p>
          <div className="grid grid-cols-5 gap-2">
            {blocks.filter((b) => b !== "Villows").map((b) => (
              <button key={b} onClick={() => { setBlock(b); setErr(""); setSaved(null); }}
                className={`press card py-2.5 font-display text-lg font-extrabold ${block === b ? "bg-ink text-butter" : "bg-white"}`}>{b}</button>
            ))}
            {blocks.includes("Villows") && (
              <button onClick={() => { setBlock("Villows"); setErr(""); setSaved(null); }}
                className={`press card col-span-5 py-2.5 font-display text-lg font-extrabold ${block === "Villows" ? "bg-ink text-butter" : "bg-mint"}`}>Villows</button>
            )}
          </div>

          <p className="mb-2 mt-5 font-display text-lg font-bold">Which bin?</p>
          <div className="grid grid-cols-3 gap-2.5">
            {STREAMS.map((s) => (
              <button key={s} onClick={() => { setStream(s); setErr(""); setSaved(null); }}
                className={`press card flex flex-col items-center gap-1 px-1 py-3 ${stream === s ? "bg-ink text-butter" : STREAM_INFO[s].tone}`}>
                <BinArt stream={s} size={34} />
                <span className="font-display text-[15px] font-extrabold leading-tight">{STREAM_INFO[s].short}</span>
              </button>
            ))}
          </div>

          <label htmlFor="kg" className="mb-2 mt-5 block font-display text-lg font-bold">How many kilograms?</label>
          <div className="card flex items-center gap-2 bg-white px-4 py-1">
            <input id="kg" value={kg} onChange={(e) => { setKg(e.target.value.replace(/[^0-9.]/g, "").slice(0, 6)); setErr(""); setSaved(null); }}
              inputMode="decimal" autoComplete="off" placeholder="12.5"
              className="w-full bg-transparent py-2.5 font-display text-2xl font-bold outline-none placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:opacity-40" />
            <span className="shrink-0 font-display text-lg font-bold opacity-50">kg</span>
          </div>

          {saved && <p className="rise mt-3 rounded-xl bg-mint px-4 py-2.5 text-sm font-medium">{saved}</p>}
          {err && <p className="rise mt-3 rounded-xl bg-blush px-4 py-2.5 text-sm font-medium">{err}</p>}

          <button onClick={submit} disabled={busy}
            className="press card mt-5 w-full bg-butter py-3.5 font-display text-lg font-extrabold disabled:opacity-60">
            {busy ? "Saving…" : "Log this weight"}
          </button>
        </div>
      </div>
    </div>
  );
}
