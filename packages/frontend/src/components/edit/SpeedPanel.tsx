/**
 * Editor → Speed: the whole clip at one speed (a number), or a graph of speed
 * over the clip with ready-made curves. The sound keeps its pitch.
 */
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type KeyboardEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Pills, FieldLabel } from '@/components/ui/choice';
import { NumberControl } from '@/components/styles/EditorControls';
import { useClipStore } from '@/stores/clipStore';
import { SPEED_CURVES, SPEED_MAX, SPEED_MIN, clampSpeed, curveAt, spedDuration, type SpeedPoint } from '@/lib/clipSpeed';
import type { ClipData, ClipEdits } from '@/types';

const fmt = (s: number) => (s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const fmtX = (v: number) => `${Number(v.toFixed(2))}x`;
const QUICK = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

export function SpeedPanel({ clip, updateEdits, getPlayhead }: {
  clip: ClipData;
  updateEdits: (patch: Partial<ClipEdits>) => Promise<void> | void;
  getPlayhead?: () => number;
}) {
  const sp = clip.edits?.speed;
  const [mode, setMode] = useState<'number' | 'graph'>(sp?.curve?.length ? 'graph' : 'number');
  useEffect(() => setMode(clip.edits?.speed?.curve?.length ? 'graph' : 'number'), [clip.clip_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const rate = sp?.rate ?? 1;
  const before = clip.end_time - clip.start_time;
  const after = spedDuration(clip);
  const setRate = (v: number) => void updateEdits({ speed: Math.abs(v - 1) < 0.001 ? undefined : { rate: clampSpeed(v) } });
  const setCurve = (points: SpeedPoint[], curveName?: string) => void updateEdits({ speed: { curve: points, curveName } });
  const applyAll = async () => {
    const { clips, updateClip } = useClipStore.getState();
    await Promise.all(clips.filter((c) => c.clip_id !== clip.clip_id).map((c) => updateClip(c.clip_id, { edits: { ...(c.edits ?? {}), speed: sp } })));
  };

  return (
    <div className="space-y-5">
      <div>
        <Pills label="How the speed is set" value={mode} onChange={(m) => {
          setMode(m);
          if (m === 'number' && sp?.curve) void updateEdits({ speed: undefined });
        }} options={[{ value: 'number', label: 'Number' }, { value: 'graph', label: 'Graph' }]} />
        <p className="mt-2 text-xs leading-5 text-text-dim">
          {Math.abs(after - before) < 0.05 ? `Plays at normal speed: ${fmt(before)}.` : `Plays in ${fmt(after)} instead of ${fmt(before)}.`} The voice keeps its pitch.
        </p>
      </div>

      {mode === 'number' ? (
        <div className="space-y-3">
          <NumberControl label="Speed" value={Number(rate.toFixed(2))} min={SPEED_MIN} max={SPEED_MAX} step={0.05} unit="x" onChange={setRate} />
          <div role="radiogroup" aria-label="Quick speeds" className="flex flex-wrap gap-1.5">
            {QUICK.map((q) => {
              const on = !sp?.curve && Math.abs(rate - q) < 0.001;
              return (
                <button key={q} type="button" role="radio" aria-checked={on} onClick={() => setRate(q)}
                  className={cn('h-8 rounded-lg px-3 text-xs font-medium ring-1', on ? 'bg-accent/[0.08] text-text ring-accent/70' : 'text-text-muted ring-white/[0.1] hover:text-text')}>{fmtX(q)}</button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <FieldLabel>Ready-made</FieldLabel>
            <div role="radiogroup" aria-label="Ready-made speed curves" className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
              {SPEED_CURVES.map((c) => {
                const on = sp?.curveName === c.id;
                return (
                  <button key={c.id} type="button" role="radio" aria-checked={on} title={c.hint} onClick={() => setCurve(c.points.map((p) => ({ ...p })), c.id)}
                    className={cn('flex flex-col items-center gap-1 rounded-lg p-1.5 ring-1', on ? 'bg-accent/[0.06] ring-accent/70' : 'ring-white/[0.08] hover:ring-white/20')}>
                    <CurveThumb points={c.points} on={on} />
                    <span className={cn('text-[11px] font-medium', on ? 'text-text' : 'text-text-muted')}>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <FieldLabel>Your curve</FieldLabel>
            <SpeedGraph points={sp?.curve?.length ? sp.curve : [{ x: 0, y: 1 }, { x: 1, y: 1 }]} duration={before}
              onChange={(pts) => setCurve(pts)} getPlayhead={getPlayhead ? () => (getPlayhead() - clip.start_time) / Math.max(0.01, before) : undefined} />
            <p className="mt-2 text-xs leading-5 text-text-dim">Drag a point up to speed up, down to slow down. Click the line to add a point; select one and press Delete to remove it.</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-t border-white/[0.06] pt-4">
        <button type="button" disabled={!sp} onClick={() => { void updateEdits({ speed: undefined }); }}
          className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-40">Normal speed</button>
        <button type="button" onClick={() => void applyAll()}
          className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">Use on every clip</button>
      </div>
    </div>
  );
}

// Speed ↔ height: 4x at the top, 1x in the middle, 0.25x at the bottom (log scale).
const W = 300, H = 140, PAD = 10;
const yOf = (v: number) => H / 2 - (Math.log2(clampSpeed(v)) / 2) * (H / 2 - PAD);
const vOf = (y: number) => clampSpeed(2 ** (((H / 2 - y) / (H / 2 - PAD)) * 2));
const xOf = (x: number) => PAD + x * (W - 2 * PAD);
const fxOf = (px: number) => Math.min(1, Math.max(0, (px - PAD) / (W - 2 * PAD)));

function CurveThumb({ points, on }: { points: SpeedPoint[]; on: boolean }) {
  const d = Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${(i / 40) * 80},${30 - (Math.log2(curveAt(points, i / 40)) / 2) * 13}`).join(' ');
  return (
    <svg viewBox="0 0 80 60" className="h-9 w-full" aria-hidden>
      <line x1="0" y1="30" x2="80" y2="30" stroke="currentColor" className="text-white/15" strokeDasharray="2 3" />
      <path d={d} fill="none" strokeWidth="2.5" strokeLinecap="round" className={on ? 'stroke-accent' : 'stroke-white/60'} />
    </svg>
  );
}

function SpeedGraph({ points, duration, onChange, getPlayhead }: {
  points: SpeedPoint[]; duration: number; onChange: (pts: SpeedPoint[]) => void; getPlayhead?: () => number;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<SpeedPoint[] | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const drag = useRef<number | null>(null);
  const pts = draft ?? points;
  const [ph, setPh] = useState<number | null>(null);
  useEffect(() => {
    if (!getPlayhead) return;
    const t = window.setInterval(() => setPh(getPlayhead()), 200);
    return () => clearInterval(t);
  }, [getPlayhead]);

  const toLocal = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const sorted = (list: SpeedPoint[]) => [...list].sort((a, b) => a.x - b.x);
  const commit = (list: SpeedPoint[]) => { setDraft(null); onChange(sorted(list).map((p) => ({ x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(3)) }))); };

  const down = (e: RPointerEvent<SVGSVGElement>) => {
    const { x, y } = toLocal(e);
    const hit = pts.findIndex((p) => Math.hypot(xOf(p.x) - x, yOf(p.y) - y) < 12);
    let i = hit;
    if (hit < 0) {
      // Add a point on the line where it was clicked.
      const fx = fxOf(x);
      const next = sorted([...pts, { x: fx, y: curveAt(pts, fx) }]);
      i = next.findIndex((p) => p.x === fx);
      setDraft(next);
    } else setDraft(pts);
    setSel(i);
    drag.current = i;
    svg.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (drag.current == null || !draft) return;
    const { x, y } = toLocal(e);
    const i = drag.current;
    const next = draft.map((p, k) => {
      if (k !== i) return p;
      // Ends stay at the ends; others stay between their neighbours.
      const lo = k === 0 ? 0 : draft[k - 1].x + 0.01, hi = k === draft.length - 1 ? 1 : draft[k + 1].x - 0.01;
      const fx = k === 0 ? 0 : k === draft.length - 1 ? 1 : Math.min(hi, Math.max(lo, fxOf(x)));
      return { x: fx, y: vOf(y) };
    });
    setDraft(next);
  };
  const up = () => { if (drag.current != null && draft) commit(draft); drag.current = null; };
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (sel == null || !pts[sel]) return;
    const p = pts[sel];
    let next: SpeedPoint[] | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') next = pts.map((q, k) => (k === sel ? { ...q, y: clampSpeed(q.y * (e.key === 'ArrowUp' ? 1.1 : 1 / 1.1)) } : q));
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && sel > 0 && sel < pts.length - 1) {
      const dx = e.key === 'ArrowRight' ? 0.02 : -0.02;
      next = pts.map((q, k) => (k === sel ? { ...q, x: Math.min(pts[k + 1].x - 0.01, Math.max(pts[k - 1].x + 0.01, q.x + dx)) } : q));
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel > 0 && sel < pts.length - 1) { next = pts.filter((_, k) => k !== sel); setSel(null); }
    if (next) { e.preventDefault(); commit(next); }
    void p;
  };

  const line = Array.from({ length: 121 }, (_, i) => `${i ? 'L' : 'M'}${xOf(i / 120)},${yOf(curveAt(pts, i / 120))}`).join(' ');
  const selPt = sel != null ? pts[sel] : null;
  return (
    <div className="space-y-2">
      <div className="relative rounded-xl bg-black/25 ring-1 ring-white/[0.08]">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-accent"
          role="application" aria-label="Speed graph" tabIndex={0} onKeyDown={key}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {[4, 2, 1, 0.5, 0.25].map((v) => (
            <g key={v}>
              <line x1={PAD} x2={W - PAD} y1={yOf(v)} y2={yOf(v)} stroke="currentColor" className={v === 1 ? 'text-white/25' : 'text-white/[0.07]'} strokeDasharray={v === 1 ? '3 4' : undefined} />
              <text x={W - PAD - 2} y={yOf(v) - 3} textAnchor="end" className="fill-white/35 text-[9px]">{fmtX(v)}</text>
            </g>
          ))}
          {ph != null && ph >= 0 && ph <= 1 && <line x1={xOf(ph)} x2={xOf(ph)} y1={PAD / 2} y2={H - PAD / 2} className="stroke-white/60" strokeWidth="1" />}
          <path d={line} fill="none" strokeWidth="2.5" strokeLinecap="round" className="stroke-accent" />
          {pts.map((p, i) => (
            <circle key={i} cx={xOf(p.x)} cy={yOf(p.y)} r={sel === i ? 7 : 5.5} className={cn(sel === i ? 'fill-accent stroke-white' : 'fill-[#16181d] stroke-accent')} strokeWidth="2" />
          ))}
        </svg>
        <div className="flex justify-between px-2.5 pb-1.5 text-[10px] tabular-nums text-text-dim"><span>0 s</span><span>{fmt(duration)}</span></div>
      </div>
      {selPt && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          <span>Point at {fmt(selPt.x * duration)}:</span>
          <input type="number" aria-label="Speed at this point" min={SPEED_MIN} max={SPEED_MAX} step={0.05} value={Number(selPt.y.toFixed(2))}
            onChange={(e) => { const v = Number(e.target.value); if (v > 0) commit(pts.map((q, k) => (k === sel ? { ...q, y: clampSpeed(v) } : q))); }}
            className="h-8 w-20 rounded-lg bg-input px-2 text-[13px] tabular-nums text-text outline-none ring-1 ring-white/[0.1] focus:ring-white/30" />
          <span>x</span>
          {sel! > 0 && sel! < pts.length - 1 && (
            <button type="button" onClick={() => { commit(pts.filter((_, k) => k !== sel)); setSel(null); }}
              className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-text-muted ring-1 ring-white/[0.1] hover:text-error">
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove point
            </button>
          )}
        </div>
      )}
    </div>
  );
}
