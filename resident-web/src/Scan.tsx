import { useCallback, useEffect, useRef, useState } from "react";
import { X, Camera, Images, RefreshCw, CircleAlert, Sparkles, Cpu } from "lucide-react";
import Sheet from "./Sheet";
import AnswerCard from "./AnswerCard";
import { AiRing } from "./ui";
import { BIN_INFO, BinArt, ORDER } from "./Bins";
import { api, type AnswerData, type BinId, type Session, type Source } from "./api";
import { classify, isLoaded, load, CONFIDENCE_FLOOR, type Prediction } from "./classifier";

// What the vision model is sent: small enough to post over mobile data, large
// enough to read a label on a packet.
const SEND_SIZE = 448;
const SEND_QUALITY = 0.72;

type Phase =
  | { at: "camera" }
  | { at: "warming" }
  | { at: "thinking"; shot: string; stage: "device" | "vision" }
  | { at: "result"; shot: string; card: AnswerData; source: Source | null; by: "device" | "vision"; confidence: number | null; scanId: number | null }
  | { at: "nothing"; shot: string; title: string; body: string }
  | { at: "trouble"; message: string };

/** Draw whatever was captured into a canvas, then hand back a JPEG data URL. */
function toJpeg(source: CanvasImageSource, w: number, h: number, size: number, quality: number) {
  const side = Math.min(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", quality);
}

/** The on-device model's own answer, in the shape the answer card already renders. */
function deviceCard(top: Prediction): AnswerData {
  const info = BIN_INFO[top.info.bin];
  return {
    type: "bin",
    item: top.info.label,
    countsAs: "",
    bin: top.info.bin,
    say: `That looks like ${top.info.label.toLowerCase()}, so it goes in your ${info.label.toLowerCase()}.`,
    variants: [],
    tips: top.info.note ? [top.info.note] : [],
  };
}

export default function Scan({ session, onClose, onAsk }: { session: Session; onClose: () => void; onAsk: (q: string) => void }) {
  const [phase, setPhase] = useState<Phase>({ at: "camera" });
  const [corrected, setCorrected] = useState<BinId | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  // Set on mount as well as cleared on unmount: StrictMode mounts, cleans up and
  // mounts again, and a ref that is only ever cleared stays false for good.
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const stopCamera = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCameraOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    if (stream.current) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      if (!alive.current) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
      }
      setCameraOn(true);
    } catch {
      // No camera, or permission refused. The photo picker still works, so this
      // isn't an error state, just a quieter one.
      setCameraOn(false);
    }
  }, []);

  useEffect(() => {
    if (phase.at === "camera") void startCamera();
    return undefined;
  }, [phase.at, startCamera]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  // Warm the model up as soon as the sheet opens, so the first shutter press
  // doesn't sit waiting on a 9 MB download.
  useEffect(() => { void load().catch(() => {}); }, []);

  const reset = () => { setCorrected(null); setPhase({ at: "camera" }); };

  async function handle(source: CanvasImageSource, w: number, h: number) {
    const shot = toJpeg(source, w, h, SEND_SIZE, SEND_QUALITY);
    stopCamera();
    setCorrected(null);

    if (!isLoaded()) setPhase({ at: "warming" });
    let ranked: Prediction[];
    try {
      ranked = await classify(source, w, h);
    } catch {
      // The model couldn't load or run. The vision model can still answer.
      ranked = [];
    }
    if (!alive.current) return;

    const top = ranked[0];
    if (top && top.confidence >= CONFIDENCE_FLOOR) {
      setPhase({ at: "thinking", shot, stage: "device" });
      const card = deviceCard(top);
      let scanId: number | null = null;
      try {
        ({ id: scanId } = await api.logScan(
          { item: top.info.label, predicted: top.info.id, confidence: top.confidence, bin: top.info.bin },
          session,
        ));
      } catch {
        // Logging is for the committee's statistics, never a reason to withhold
        // an answer the resident is waiting on.
      }
      if (!alive.current) return;
      setPhase({ at: "result", shot, card, source: null, by: "device", confidence: top.confidence, scanId });
      return;
    }

    setPhase({ at: "thinking", shot, stage: "vision" });
    try {
      const hints = ranked.slice(0, 3).map((p) => ({ label: p.info.label, confidence: p.confidence }));
      const out = await api.vision(shot, hints, session);
      if (!alive.current) return;
      if (out.kind === "bin") {
        setPhase({ at: "result", shot, card: out.card, source: out.source, by: "vision", confidence: out.confidence, scanId: out.scanId });
      } else if (out.kind === "unclear") {
        setPhase({ at: "nothing", shot, title: "I couldn't quite make that out", body: out.reason || "Could you try another photo, a little closer?" });
      } else if (out.kind === "not_waste") {
        setPhase({ at: "nothing", shot, title: "That doesn't look like waste", body: `This looks like ${out.saw}. Point the camera at the item you want to throw away.` });
      } else if (out.kind === "not_covered") {
        setPhase({ at: "nothing", shot, title: `The guidelines don't cover ${out.item} yet`, body: "I've passed this on to the committee. In the meantime, ask Bin-Buddy and it will tell you what it does know." });
      } else {
        setPhase({ at: "nothing", shot, title: "The scanner is resting", body: "I can't reach the server just now. Please try again in a moment, or ask Bin-Buddy instead." });
      }
    } catch (e) {
      if (!alive.current) return;
      setPhase({ at: "trouble", message: (e as Error).message });
    }
  }

  function shutter() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    void handle(v, v.videoWidth, v.videoHeight);
  }

  function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const img = new Image();
    img.onload = () => { void handle(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(img.src); };
    img.onerror = () => setPhase({ at: "trouble", message: "That file isn't an image I can read." });
    img.src = URL.createObjectURL(f);
  }

  async function correct(bin: BinId) {
    setCorrected(bin);
    if (phase.at !== "result" || phase.scanId === null) return;
    try { await api.correctScan(phase.scanId, bin); } catch { /* the thanks still stands */ }
  }

  return (
    <Sheet label="Scan an item" onClose={onClose} dark className="flex flex-col">
      <div data-sheet-handle className="mx-auto flex w-full max-w-[480px] shrink-0 items-center justify-between px-5 pb-3 pt-5 text-white">
        <div className="min-w-0">
          <p className="font-display text-lg font-extrabold leading-tight">Scan an item</p>
          <p className="text-xs opacity-70">Point at the thing, not the bin</p>
        </div>
        <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-butter text-ink active:scale-95"><X size={20} /></button>
      </div>

      <div data-nodrag className="mx-auto min-h-0 w-full max-w-[480px] flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
        {(phase.at === "camera" || phase.at === "warming") && (
          <>
            <AiRing on={phase.at === "warming"} className="block overflow-hidden rounded-[26px]">
              <div className="relative aspect-square w-full overflow-hidden rounded-[26px] border-2 border-white/20 bg-black">
                <video ref={video} playsInline muted autoPlay className="h-full w-full object-cover" />
                {!cameraOn && (
                  <div className="absolute inset-0 grid place-items-center px-6 text-center text-white">
                    <div>
                      <Camera size={34} className="mx-auto opacity-60" />
                      <p className="mt-3 font-display text-lg font-extrabold leading-tight">The camera isn't available</p>
                      <p className="mt-1 text-sm leading-snug opacity-75">You can still choose a photo from your gallery below.</p>
                    </div>
                  </div>
                )}
                <span className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-dashed border-white/35" />
              </div>
            </AiRing>

            <p className="mt-4 text-center text-sm leading-snug text-white/75">
              {phase.at === "warming" ? "Getting the scanner ready, one moment." : "Hold the item in the frame and tap the button."}
            </p>

            <div className="mt-4 flex items-center justify-center gap-4">
              <button onClick={() => file.current?.click()} aria-label="Choose a photo"
                className="grid h-12 w-12 place-items-center rounded-full bg-white/15 text-white active:scale-95"><Images size={20} /></button>
              <button onClick={shutter} disabled={!cameraOn} aria-label="Take the photo"
                className="press grid h-[72px] w-[72px] place-items-center rounded-full border-[3px] border-ink bg-butter text-ink shadow-[0_4px_0_#12332a] disabled:opacity-40">
                <Camera size={28} />
              </button>
              <span className="h-12 w-12" aria-hidden="true" />
            </div>
            <input ref={file} type="file" accept="image/*" onChange={pick} className="hidden" />
          </>
        )}

        {phase.at === "thinking" && (
          <>
            <AiRing on className="block overflow-hidden rounded-[26px]">
              <img src={phase.shot} alt="" className="aspect-square w-full rounded-[26px] border-2 border-white/20 object-cover" />
            </AiRing>
            <p className="mt-4 flex items-center justify-center gap-2 text-center text-sm font-medium text-white/80">
              {phase.stage === "device" ? <Cpu size={16} /> : <Sparkles size={16} />}
              {phase.stage === "device" ? "Reading it on your phone" : "Taking a closer look"}
            </p>
          </>
        )}

        {phase.at === "result" && (
          <>
            <img src={phase.shot} alt="" className="mb-3 aspect-[3/2] w-full rounded-[22px] border-2 border-white/20 object-cover" />
            <AnswerCard card={phase.card} source={phase.source} />

            <p className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] font-medium text-white/55">
              {phase.by === "device" ? <Cpu size={12} /> : <Sparkles size={12} />}
              {phase.by === "device"
                ? `Recognised on your phone${phase.confidence ? `, ${Math.round(phase.confidence * 100)}% sure` : ""}`
                : "Checked against the society guidelines"}
            </p>

            <div className="mt-5 rounded-[22px] bg-white/10 p-4">
              {corrected ? (
                <p className="text-center text-sm leading-snug text-white/85">
                  Thank you. I've noted it should be {BIN_INFO[corrected].label.toLowerCase()}, and that helps the scanner get better.
                </p>
              ) : (
                <>
                  <p className="text-center text-sm font-bold text-white">Not the right bin?</p>
                  <p className="mt-0.5 text-center text-[13px] leading-snug text-white/65">Tell me where it should go.</p>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {ORDER.map((bin) => (
                      <button key={bin} onClick={() => correct(bin)}
                        className="press flex flex-col items-center gap-1 rounded-2xl bg-white/10 px-1 py-2 text-white active:scale-95">
                        <BinArt bin={bin} size={28} />
                        <span className="text-[11px] font-bold leading-tight">{BIN_INFO[bin].short}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="mt-4 flex gap-2.5">
              <button onClick={reset} className="press card flex flex-1 items-center justify-center gap-2 bg-butter py-3 font-display text-[15px] font-extrabold text-ink">
                <RefreshCw size={17} /> Scan another
              </button>
              <button onClick={() => onAsk(phase.card.type === "bin" && phase.card.item ? `Tell me more about ${phase.card.item}` : "What goes in each bin?")}
                className="press card flex flex-1 items-center justify-center bg-white py-3 font-display text-[15px] font-extrabold text-ink">
                Ask about it
              </button>
            </div>
          </>
        )}

        {phase.at === "nothing" && (
          <>
            <img src={phase.shot} alt="" className="mb-4 aspect-[3/2] w-full rounded-[22px] border-2 border-white/20 object-cover" />
            <div className="card bg-white p-4">
              <p className="font-display text-xl font-extrabold leading-tight">{phase.title}</p>
              <p className="mt-1.5 text-[15px] leading-snug opacity-80">{phase.body}</p>
            </div>
            <div className="mt-4 flex gap-2.5">
              <button onClick={reset} className="press card flex flex-1 items-center justify-center gap-2 bg-butter py-3 font-display text-[15px] font-extrabold text-ink">
                <RefreshCw size={17} /> Try again
              </button>
              <button onClick={() => onAsk("What goes in each bin?")}
                className="press card flex flex-1 items-center justify-center bg-white py-3 font-display text-[15px] font-extrabold text-ink">
                Ask Bin-Buddy
              </button>
            </div>
          </>
        )}

        {phase.at === "trouble" && (
          <div className="card mt-6 bg-white p-4">
            <p className="flex items-center gap-2 font-display text-lg font-extrabold leading-tight"><CircleAlert size={19} /> That didn't work</p>
            <p className="mt-1.5 text-[15px] leading-snug opacity-80">{phase.message}</p>
            <button onClick={reset} className="press card mt-3 flex w-full items-center justify-center gap-2 bg-butter py-3 font-display text-[15px] font-extrabold">
              <RefreshCw size={17} /> Try again
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
