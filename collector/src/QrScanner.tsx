import { useEffect, useRef, useState } from "react";
import { X, CircleAlert } from "lucide-react";

// Chrome on Android has had BarcodeDetector for years; Safari has not. Rather
// than ship a QR decoding library to every phone, the app offers the scanner
// where it exists and the bin list everywhere else.
interface DetectedBarcode { rawValue: string }
interface Detector { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

const ctor = () => (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;

export const qrSupported = () => !!ctor();

export default function QrScanner({ onFound, onClose }: { onFound: (text: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const Ctor = ctor();
    if (!Ctor) { setErr("This phone can't scan QR codes. Please pick the bin from the list instead."); return; }

    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const detector = new Ctor({ formats: ["qr_code"] });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play().catch(() => {});
        }
        const tick = async () => {
          if (stopped || !video.current?.videoWidth) { timer = window.setTimeout(tick, 200); return; }
          try {
            const found = await detector.detect(video.current);
            if (found[0]?.rawValue) { onFound(found[0].rawValue); return; }
          } catch { /* a bad frame; the next one will do */ }
          timer = window.setTimeout(tick, 200);
        };
        void tick();
      } catch {
        setErr("I couldn't open the camera. Please allow camera access, or pick the bin from the list.");
      }
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onFound]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-ink/95 px-4 pb-8 pt-5">
      <div className="mx-auto flex w-full max-w-[460px] items-center justify-between text-white">
        <p className="font-display text-lg font-extrabold">Scan the bin sticker</p>
        <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full bg-butter text-ink active:scale-95"><X size={20} /></button>
      </div>
      <div className="mx-auto mt-4 w-full max-w-[460px]">
        {err ? (
          <div className="card bg-white p-4">
            <p className="flex items-center gap-2 font-display text-lg font-extrabold leading-tight"><CircleAlert size={19} /> Can't scan here</p>
            <p className="mt-1.5 text-[15px] leading-snug opacity-80">{err}</p>
          </div>
        ) : (
          <>
            <div className="relative aspect-square w-full overflow-hidden rounded-[26px] border-2 border-white/25 bg-black">
              <video ref={video} playsInline muted autoPlay className="h-full w-full object-cover" />
              <span className="pointer-events-none absolute inset-8 rounded-2xl border-[3px] border-dashed border-butter/70" />
            </div>
            <p className="mt-4 text-center text-sm text-white/75">Hold the sticker inside the square.</p>
          </>
        )}
      </div>
    </div>
  );
}
