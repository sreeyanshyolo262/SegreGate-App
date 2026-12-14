import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Plus, Printer, Truck, CircleCheck, TriangleAlert, Scale, Cpu, Sparkles } from "lucide-react";
import { api, STREAMS, type BinSticker, type Collection, type Collector } from "../api";
import { Button, Card, Field, Modal, PageHeader, Toast, fmtDate, inputCls } from "../ui";

const STREAM_LABEL = { wet: "Wet", dry: "Dry", reject: "Reject" } as const;
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const blockName = (b: string) => (b === "Villows" ? "Villows" : `Block ${b}`);

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <Card className="p-5">
      <div className="flex items-center gap-2 text-muted">{icon}<span className="text-sm font-medium">{label}</span></div>
      <p className="mt-2 text-3xl font-semibold">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

/** A printable sheet of bin stickers. Opens in a new window so the admin's own
 *  print dialog handles paper size, and nothing in the console is disturbed. */
async function printStickers(bins: BinSticker[]) {
  const cards = await Promise.all(bins.map(async (b) => {
    const svg = await QRCode.toString(b.qr, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
    return `<div class="s">
      <div class="q">${svg}</div>
      <p class="b">${blockName(b.block)}</p>
      <p class="t">${b.label}</p>
      <p class="w">${b.where}</p>
      <p class="i">${b.id}</p>
    </div>`;
  }));

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>SegreGate bin stickers</title>
  <style>
    @page { size: A4; margin: 10mm; }
    body { font-family: system-ui, sans-serif; margin: 0; color: #12332a; }
    .g { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; }
    .s { border: 2px solid #12332a; border-radius: 6mm; padding: 5mm; text-align: center; break-inside: avoid; }
    .q { margin: 0 auto 3mm; width: 34mm; height: 34mm; }
    .q svg { width: 100%; height: 100%; display: block; }
    .b { margin: 0; font-size: 13pt; font-weight: 800; }
    .t { margin: 1mm 0 0; font-size: 11pt; font-weight: 700; }
    .w { margin: 1mm 0 0; font-size: 8pt; color: #4a6b5e; }
    .i { margin: 2mm 0 0; font-size: 6.5pt; color: #8aa399; font-family: ui-monospace, monospace; }
    h1 { font-size: 13pt; margin: 0 0 5mm; }
  </style></head><body>
  <h1>SegreGate bin stickers · Ajmera Infinity · ${bins.length} bins</h1>
  <div class="g">${cards.join("")}</div>
  <script>window.onload = () => window.print();<\/script>
  </body></html>`;

  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  return true;
}

export default function CollectionPage() {
  const [data, setData] = useState<Collection | null>(null);
  const [crew, setCrew] = useState<Collector[] | null>(null);
  const [bins, setBins] = useState<BinSticker[] | null>(null);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState<{ msg: string; error?: boolean } | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [blockFilter, setBlockFilter] = useState("All");

  const load = useCallback(() => {
    Promise.all([api.collection(), api.collectors(), api.bins()])
      .then(([c, people, b]) => { setData(c); setCrew(people); setBins(b); setErr(""); })
      .catch((e) => setErr((e as Error).message));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const blocks = useMemo(() => ["All", ...new Set((bins ?? []).map((b) => b.block))], [bins]);
  const shown = useMemo(() => (bins ?? []).filter((b) => blockFilter === "All" || b.block === blockFilter), [bins, blockFilter]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const made = await api.addCollector(name.trim());
      setAdding(false);
      setName("");
      load();
      setToast({ msg: `${made.name} can sign in with the code ${made.code}` });
    } catch (x) {
      setToast({ msg: (x as Error).message, error: true });
    }
    setBusy(false);
  }

  async function toggle(c: Collector) {
    try { await api.setCollectorActive(c.id, !c.active); load(); }
    catch (x) { setToast({ msg: (x as Error).message, error: true }); }
  }

  if (err) return <Card className="p-6 text-red-600">{err}</Card>;
  if (!data || !crew || !bins) return <p className="text-muted">Loading…</p>;

  return (
    <>
      <PageHeader
        title="Collection"
        sub={`What the collectors found over the last ${data.days} days, and how the resident scanner is doing.`}
        action={<Button onClick={() => setAdding(true)}><Plus size={16} /> Add a collector</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<Truck size={16} />} label="Bin checks" value={String(data.checks)} sub={`${data.byRating.clean} clean · ${data.byRating.minor} minor · ${data.byRating.major} major`} />
        <Stat icon={<TriangleAlert size={16} />} label="Contamination" value={pct(data.contamination)} sub="Share of bins not rated clean" />
        <Stat icon={<Scale size={16} />} label="Weight logged" value={`${Math.round(STREAMS.reduce((t, s) => t + data.kg[s], 0) * 10) / 10} kg`} sub={STREAMS.map((s) => `${STREAM_LABEL[s]} ${data.kg[s]}`).join(" · ")} />
        <Stat icon={<Cpu size={16} />} label="Scanner accuracy" value={pct(data.scans.accuracy)} sub={`${data.scans.total} scans, ${data.scans.corrected} corrected by residents`} />
      </div>

      <Card className="mt-6 p-5">
        <div className="flex items-center gap-2"><Sparkles size={16} className="text-muted" /><h2 className="font-semibold">Where the scanner answered from</h2></div>
        <p className="mt-1 text-sm text-muted">
          {data.scans.total === 0
            ? "No photo scans yet."
            : `${data.scans.onDevice} answered on the resident's own phone, ${data.scans.vision} needed the vision model on the server.`}
        </p>
        {data.scans.total > 0 && (
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-surface">
            <div className="bg-brand" style={{ width: `${(data.scans.onDevice / data.scans.total) * 100}%` }} />
            <div className="bg-accent" style={{ width: `${(data.scans.vision / data.scans.total) * 100}%` }} />
          </div>
        )}
      </Card>

      <Card className="mt-6 overflow-hidden">
        <div className="border-b border-line px-5 py-4"><h2 className="font-semibold">By block</h2></div>
        {data.blocks.length === 0 ? (
          <p className="p-5 text-sm text-muted">No checks logged yet. Once a collector starts their round, blocks appear here.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-5 py-2.5">Block</th><th className="px-5 py-2.5">Checks</th><th className="px-5 py-2.5">Contamination</th><th className="px-5 py-2.5">Weight</th></tr>
            </thead>
            <tbody>
              {data.blocks.map((b) => (
                <tr key={b.block} className="border-t border-line">
                  <td className="px-5 py-2.5 font-medium">{blockName(b.block)}</td>
                  <td className="px-5 py-2.5">{b.checks}</td>
                  <td className="px-5 py-2.5">
                    <span className={b.contamination !== null && b.contamination > 0.3 ? "font-semibold text-red-600" : ""}>{pct(b.contamination)}</span>
                  </td>
                  <td className="px-5 py-2.5">{b.kg} kg</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="mt-6 overflow-hidden">
        <div className="border-b border-line px-5 py-4"><h2 className="font-semibold">Collectors</h2>
          <p className="mt-0.5 text-sm text-muted">Give each person their code. Turning someone off stops their code working straight away.</p>
        </div>
        {crew.length === 0 ? (
          <p className="p-5 text-sm text-muted">No collectors yet. Add one and give them the code it shows.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-5 py-2.5">Name</th><th className="px-5 py-2.5">Code</th><th className="px-5 py-2.5">Last seen</th><th className="px-5 py-2.5"></th></tr>
            </thead>
            <tbody>
              {crew.map((c) => (
                <tr key={c.id} className="border-t border-line">
                  <td className="px-5 py-2.5 font-medium">{c.name}</td>
                  <td className="px-5 py-2.5"><code className="rounded-md bg-surface px-2 py-1 font-mono tracking-widest">{c.code}</code></td>
                  <td className="px-5 py-2.5 text-muted">{c.lastSeen ? fmtDate(c.lastSeen) : "never"}</td>
                  <td className="px-5 py-2.5 text-right">
                    <Button variant={c.active ? "ghost" : "primary"} onClick={() => toggle(c)}>
                      {c.active ? "Turn off" : "Turn on"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="mt-6 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-semibold">Bin stickers</h2>
            <p className="mt-0.5 text-sm text-muted">Print these and stick one on each bin. A collector scans it to open that bin's check.</p>
          </div>
          <div className="flex items-center gap-2">
            <select value={blockFilter} onChange={(e) => setBlockFilter(e.target.value)} className={`${inputCls} w-auto`}>
              {blocks.map((b) => <option key={b} value={b}>{b === "All" ? "Every block" : blockName(b)}</option>)}
            </select>
            <Button onClick={async () => {
              const ok = await printStickers(shown);
              if (!ok) setToast({ msg: "Your browser blocked the print window. Allow pop-ups for this page.", error: true });
            }}>
              <Printer size={16} /> Print {shown.length}
            </Button>
          </div>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted"><CircleCheck size={13} /> {bins.length} bins in all: {STREAMS.length} per block.</p>
      </Card>

      {adding && (
        <Modal title="Add a collector" onClose={() => setAdding(false)}>
          <form onSubmit={add}>
            <Field label="Their name" hint="Only the committee sees this. A code is generated for them.">
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Ravi Kumar" />
            </Field>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => setAdding(false)}>Cancel</Button>
              <Button disabled={busy || !name.trim()}>{busy ? "Adding…" : "Add and make a code"}</Button>
            </div>
          </form>
        </Modal>
      )}

      {toast && <Toast msg={toast.msg} error={toast.error} />}
    </>
  );
}
