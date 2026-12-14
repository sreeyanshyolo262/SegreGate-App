import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { api, save, setCode, type Collector } from "./api";

export default function Login({ onDone }: { onDone: (c: Collector) => void }) {
  const [code, setField] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (code.length < 4) return setErr("Please enter the full code from your slip.");
    setBusy(true);
    setErr("");
    try {
      setCode(code);
      const c = await api.login(code);
      save(c);
      onDone(c);
    } catch (x) {
      setCode("");
      setErr((x as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="rise mx-auto w-full max-w-[460px] px-5 pb-10 pt-8">
      <div className="card relative overflow-hidden bg-moss p-5 text-white">
        <div className="absolute -right-7 -top-7 h-28 w-28 rounded-full bg-butter/20" />
        <div className="relative">
          <p className="text-sm font-medium opacity-80">Ajmera Infinity</p>
          <h1 className="mt-0.5 font-display text-[27px] font-extrabold leading-[1.08]">Collector round</h1>
          <p className="mt-2.5 text-sm leading-snug opacity-90">
            Check each bin, rate how well it was segregated, and log the weight at handover. Your checks are what the block scores are built on.
          </p>
        </div>
      </div>

      <label htmlFor="code" className="mb-2 mt-6 block font-display text-lg font-bold">Your collector code</label>
      <div className="card bg-white px-4 py-1">
        <input
          id="code"
          value={code}
          onChange={(e) => { setField(e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8)); setErr(""); }}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. 4TCECU"
          className="w-full bg-transparent py-2.5 font-display text-2xl font-bold tracking-[0.18em] outline-none placeholder:font-sans placeholder:text-base placeholder:tracking-normal placeholder:opacity-40"
        />
      </div>
      <p className="mt-2 text-[13px] leading-snug opacity-60">The committee gives you this code. If it stops working, ask them for a new one.</p>

      {err && <p className="rise mt-3 rounded-xl bg-blush px-4 py-2.5 text-sm font-medium">{err}</p>}

      <button disabled={busy} className="press card mt-6 flex w-full items-center justify-center gap-2 bg-butter py-3.5 font-display text-lg font-extrabold disabled:opacity-60">
        {busy ? "Just a moment…" : <>Start the round <ArrowRight size={20} /></>}
      </button>
    </form>
  );
}
