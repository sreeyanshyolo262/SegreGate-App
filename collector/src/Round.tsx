import { ChevronRight, QrCode, Scale, LogOut } from "lucide-react";
import { RATING_INFO, STREAM_INFO, type Bin, type RouteData, type Today } from "./api";
import { BinArt, Card, Progress, RatingMark } from "./ui";

const where = (block: string) => (block === "Villows" ? "Villows" : `Block ${block}`);

function BinRow({ bin, onOpen }: { bin: Bin; onOpen: (b: Bin) => void }) {
  const info = STREAM_INFO[bin.stream];
  return (
    <button onClick={() => onOpen(bin)}
      className={`press card-soft flex w-full items-center gap-2.5 px-2.5 py-2 text-left ${bin.checked ? "bg-white/70" : info.tone}`}>
      <span className={bin.checked ? "opacity-45" : ""}><BinArt stream={bin.stream} size={32} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold leading-tight">{info.short}</span>
        {bin.checked && bin.rating
          ? <span className="block text-[12px] leading-tight opacity-65">{RATING_INFO[bin.rating].label}</span>
          : <span className="block text-[12px] leading-tight opacity-55">Not checked</span>}
      </span>
      {bin.checked && bin.rating ? <RatingMark rating={bin.rating} size={18} /> : <ChevronRight size={17} className="shrink-0 opacity-45" />}
    </button>
  );
}

export default function Round({
  route, today, onOpen, onScan, onWeights, onSignOut,
}: {
  route: RouteData;
  today: Today | null;
  onOpen: (b: Bin) => void;
  onScan: () => void;
  onWeights: () => void;
  onSignOut: () => void;
}) {
  const totalKg = today ? Math.round(Object.values(today.kg).reduce((a, b) => a + b, 0) * 10) / 10 : 0;

  return (
    <div className="mx-auto w-full max-w-[460px] px-5 pb-16 pt-7">
      <header className="rise flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium opacity-55">Ajmera Infinity</p>
          <h1 className="font-display text-[28px] font-extrabold leading-tight">Today's round</h1>
          <p className="mt-0.5 text-sm font-medium opacity-65">{route.collector.name}</p>
        </div>
        <button onClick={onSignOut} aria-label="Sign out" title="Sign out"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-ink/15 text-ink/70 active:scale-95"><LogOut size={17} /></button>
      </header>

      <Card tone="bg-moss" className="rise mt-4 p-4 text-white">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-[32px] font-extrabold leading-none">{route.done}<span className="text-lg opacity-60"> / {route.total}</span></p>
            <p className="mt-1 text-sm opacity-80">bins checked today</p>
          </div>
          {today && (
            <div className="text-right">
              <p className="font-display text-[22px] font-extrabold leading-none">{totalKg} kg</p>
              <p className="mt-1 text-sm opacity-80">logged</p>
            </div>
          )}
        </div>
        <div className="mt-3"><Progress done={route.done} total={route.total} /></div>
        {today && today.checks > 0 && (
          <p className="mt-2.5 text-[13px] opacity-80">
            {today.byRating.clean} clean · {today.byRating.minor} minor · {today.byRating.major} major
          </p>
        )}
      </Card>

      <div className="rise mt-3 grid grid-cols-2 gap-3">
        <button onClick={onScan} className="press card flex flex-col items-start gap-2 bg-butter p-3.5 text-left">
          <span className="grid h-11 w-11 place-items-center rounded-2xl border-2 border-ink bg-white"><QrCode size={21} /></span>
          <span className="font-display text-[17px] font-extrabold leading-tight">Scan a bin</span>
          <span className="text-[13px] leading-snug opacity-70">Open it from its sticker</span>
        </button>
        <button onClick={onWeights} className="press card flex flex-col items-start gap-2 bg-peach p-3.5 text-left">
          <span className="grid h-11 w-11 place-items-center rounded-2xl border-2 border-ink bg-white"><Scale size={21} /></span>
          <span className="font-display text-[17px] font-extrabold leading-tight">Log a weight</span>
          <span className="text-[13px] leading-snug opacity-70">At handover</span>
        </button>
      </div>

      <h2 className="mb-2 mt-7 font-display text-lg font-extrabold">Every bin on the round</h2>
      <div className="space-y-3">
        {route.blocks.map((block) => {
          const bins = route.bins.filter((b) => b.block === block);
          const done = bins.filter((b) => b.checked).length;
          return (
            <Card key={block} soft tone={done === bins.length ? "bg-mint/60" : "bg-white"} className="border-2 border-ink/10 p-3">
              <div className="mb-2 flex items-baseline justify-between">
                <p className="font-display text-[17px] font-extrabold leading-tight">{where(block)}</p>
                <p className="text-[12px] font-bold opacity-55">{done}/{bins.length}</p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {bins.map((b) => <BinRow key={b.id} bin={b} onOpen={onOpen} />)}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
