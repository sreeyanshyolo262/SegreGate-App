import { useCallback, useEffect, useState } from "react";
import { api, loadSaved, save, type Bin, type Collector, type RouteData, type Today } from "./api";
import Login from "./Login";
import Round from "./Round";
import CheckSheet from "./CheckSheet";
import Weights from "./Weights";
import QrScanner from "./QrScanner";
import { Spinner } from "./ui";

type Overlay = { at: "none" } | { at: "check"; bin: Bin } | { at: "weights" } | { at: "scan" };

export default function App() {
  const [me, setMe] = useState<Collector | null>(loadSaved);
  const [route, setRoute] = useState<RouteData | null>(null);
  const [today, setToday] = useState<Today | null>(null);
  const [err, setErr] = useState("");
  const [overlay, setOverlay] = useState<Overlay>({ at: "none" });

  const signOut = useCallback(() => {
    save(null);
    setMe(null);
    setRoute(null);
    setToday(null);
    setOverlay({ at: "none" });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [r, t] = await Promise.all([api.route(), api.today()]);
      setRoute(r);
      setToday(t);
      setErr("");
    } catch (e) {
      const message = (e as Error).message;
      // A revoked or rotated code should put them back on the sign-in screen
      // rather than leaving a stale round on the phone.
      if (/not recognised|Sign in/i.test(message)) { signOut(); return; }
      setErr(message);
    }
  }, [signOut]);

  useEffect(() => {
    if (!me) return;
    void refresh();
  }, [me, refresh]);

  if (!me) return <Login onDone={setMe} />;

  if (!route) {
    return (
      <div className="mx-auto w-full max-w-[460px] px-5 pt-10">
        {err ? (
          <div className="card bg-white p-4">
            <p className="font-display text-lg font-extrabold leading-tight">Couldn't load your round</p>
            <p className="mt-1.5 text-[15px] leading-snug opacity-80">{err}</p>
            <button onClick={() => void refresh()} className="press card mt-3 w-full bg-butter py-3 font-display text-[15px] font-extrabold">Try again</button>
            <button onClick={signOut} className="mt-3 w-full text-sm font-bold underline opacity-70">Sign out</button>
          </div>
        ) : <Spinner label="Loading your round" />}
      </div>
    );
  }

  async function openFromQr(text: string) {
    setOverlay({ at: "none" });
    try {
      const found = await api.scan(text);
      const bin = route?.bins.find((b) => b.id === found.id);
      if (bin) setOverlay({ at: "check", bin });
      else setErr("That bin isn't on today's round.");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <>
      <Round
        route={route}
        today={today}
        onOpen={(bin) => setOverlay({ at: "check", bin })}
        onScan={() => setOverlay({ at: "scan" })}
        onWeights={() => setOverlay({ at: "weights" })}
        onSignOut={signOut}
      />

      {err && (
        <p className="fixed inset-x-4 bottom-4 z-30 mx-auto max-w-[430px] rounded-2xl border-2 border-ink bg-blush px-4 py-2.5 text-center text-sm font-medium shadow-[0_3px_0_#12332a]">
          {err}
        </p>
      )}

      {overlay.at === "check" && (
        <CheckSheet bin={overlay.bin} onClose={() => setOverlay({ at: "none" })}
          onDone={() => { setOverlay({ at: "none" }); void refresh(); }} />
      )}
      {overlay.at === "weights" && (
        <Weights blocks={route.blocks} onClose={() => setOverlay({ at: "none" })} onDone={() => void refresh()} />
      )}
      {overlay.at === "scan" && (
        <QrScanner onFound={(t) => void openFromQr(t)} onClose={() => setOverlay({ at: "none" })} />
      )}
    </>
  );
}
