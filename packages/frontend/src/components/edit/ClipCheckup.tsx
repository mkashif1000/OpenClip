import { useMemo, useState } from 'react';
import { ChevronDown, Play, Type, Undo2, Wand2, Check } from 'lucide-react';
import { checkHook, sentences, sentenceStartBefore, takesFor, type Word } from '@/lib/clipCheckup';
import { cn } from '@/lib/cn';
import type { ClipData, ClipEdits } from '@/types';

const FILLER = /^(so|um|uh|erm|like|and|okay|ok|well|yeah|basically|anyway|right|but|actually|look|now)$/i;

/**
 * Under the preview: the clip's opening (the first 3 seconds decide whether
 * people keep watching). Shows the words it starts with, what's wrong in
 * plain words, and a one-click fix next to each problem. Below: other
 * versions of the same moment to try. All local; nothing is sent anywhere.
 */
export function ClipCheckup({ clip, words, videoDuration, onSetRange, updateEdits, onSeek, onPlayRange }: {
  clip: ClipData; words: Word[] | null; videoDuration: number;
  onSetRange: (start: number, end: number) => void;
  updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>;
  onSeek: (sec: number) => void;
  onPlayRange?: (start: number, end: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const report = useMemo(() => (words?.length ? checkHook(words, clip.start_time, clip.end_time) : null), [words, clip.start_time, clip.end_time]);
  const base = clip.edits?.takeBase ?? { start: clip.start_time, end: clip.end_time };
  const takes = useMemo(() => (words?.length ? takesFor(words, base.start, base.end, videoDuration) : []), [words, base.start, base.end, videoDuration]);
  const inClip = useMemo(() => (words ?? []).filter((w) => w.t1 > clip.start_time && w.t0 < clip.end_time).sort((a, b) => a.t0 - b.t0), [words, clip.start_time, clip.end_time]);
  const hookText0 = clip.hook_text || clip.edits?.customTitle || clip.title;
  const hookOverlay = (clip.edits?.textOverlays ?? []).find((o) => o.id === 'hook');
  const [hookText, setHookText] = useState(hookOverlay?.text ?? hookText0);
  if (!report) return null;

  const apply = (start: number, end: number) => {
    if (!clip.edits?.takeBase) void updateEdits({ takeBase: { start: clip.start_time, end: clip.end_time } });
    onSetRange(start, end);
    onSeek(start);
  };
  const isCurrent = (s: number, e: number) => Math.abs(s - clip.start_time) < 0.05 && Math.abs(e - clip.end_time) < 0.05;
  const setTextHook = (on: boolean) => void updateEdits({
    textOverlays: [...(clip.edits?.textOverlays ?? []).filter((o) => o.id !== 'hook'),
      ...(on ? [{ id: 'hook', text: hookText.trim() || hookText0, start: clip.start_time, end: clip.start_time + 2.5, y: 34, look: 'pill' as const }] : [])],
  });

  // One fix per problem, in plain words.
  type Fix = { problem: string; why: string; label?: string; run?: () => void };
  const fixes: Fix[] = [];
  const midStart = words ? sentenceStartBefore(words, clip.start_time) : null;
  if (midStart != null) fixes.push({ problem: 'Starts in the middle of a sentence', why: 'Viewers miss what it’s about and scroll away.', label: `Start at the sentence (${(clip.start_time - midStart).toFixed(1)} s earlier)`, run: () => apply(midStart, clip.end_time) });
  let lead = 0;
  while (lead < inClip.length && FILLER.test(inClip[lead].text.replace(/[^\p{L}]/gu, ''))) lead++;
  const silence = inClip.length ? inClip[0].t0 - clip.start_time : 0;
  if (lead > 0 || silence > 0.6) {
    const t = Math.max(clip.start_time, inClip[Math.min(lead, inClip.length - 1)].t0 - 0.1);
    fixes.push({ problem: lead ? `Opens with “${inClip.slice(0, lead).map((w) => w.text.replace(/[^\p{L}']/gu, '')).join(' ')}”` : `${silence.toFixed(1)} s of silence first`, why: 'A slow first second loses people.', label: `Skip it (${(t - clip.start_time).toFixed(1)} s)`, run: () => apply(t, clip.end_time) });
  }
  if (report.betterStart) fixes.push({ problem: 'A stronger line comes a bit later', why: `“${report.betterStart.text.slice(0, 70)}…” grabs attention faster.`, label: 'Start on that line', run: () => apply(report.betterStart!.t, clip.end_time) });
  else if (report.issues.some((i) => /first line|long/.test(i))) fixes.push({ problem: 'The first line doesn’t grab attention', why: 'No question, number or bold claim at the start.', label: hookOverlay ? undefined : 'Add a text hook', run: hookOverlay ? undefined : () => setTextHook(true) });
  if (!fixes.length && report.issues.length) fixes.push({ problem: report.issues[0], why: 'Try a text hook or another version below.' });

  const tone = report.score >= 80 && !fixes.length ? 'good' : report.score >= 50 ? 'ok' : 'weak';
  const opening = inClip.slice(0, 14).map((w) => w.text.trim()).join(' ');
  const firstLineEnd = inClip.length ? Math.min(clip.end_time, (sentences(inClip)[0]?.slice(-1)[0]?.t1 ?? clip.start_time + 3) + 0.2) : clip.start_time + 3;
  const top = fixes[0];

  return (
    <div className="rounded-xl bg-white/[0.03] ring-1 ring-white/[0.07]">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span title="Opening score: how likely the first seconds keep people watching"
          className={cn('flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-xs font-bold tabular-nums',
            tone === 'good' ? 'bg-success/15 text-success' : tone === 'ok' ? 'bg-accent/15 text-accent' : 'bg-error/15 text-error')}>{report.score}</span>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left">
          <span className="block text-[13px] font-medium text-text">Opening{tone === 'good' ? ' looks strong' : `: ${top?.problem.toLowerCase() ?? 'could be stronger'}`}</span>
          <span className="block truncate text-xs text-text-dim">{tone === 'good' ? 'The first seconds get straight to the point.' : 'The first 3 seconds decide whether people keep watching.'}</span>
        </button>
        {top?.run && top.label && (
          <button type="button" onClick={top.run} className="hidden shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black sm:flex">
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" /> {top.label}
          </button>
        )}
        <button type="button" aria-label={open ? 'Hide details' : 'Show details'} onClick={() => setOpen((v) => !v)} className="shrink-0 rounded-md p-1 text-text-dim hover:text-text">
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="space-y-3.5 border-t border-white/[0.06] px-3 pb-3 pt-3">
          {opening && (
            <div className="flex items-start gap-2">
              {onPlayRange && <button type="button" onClick={() => onPlayRange(clip.start_time, firstLineEnd)} aria-label="Play the opening" className="mt-0.5 shrink-0 rounded-full bg-white/10 p-1.5 text-text hover:bg-white/15"><Play className="h-3 w-3" /></button>}
              <p className="text-xs leading-5 text-text-muted">Starts with: <span className="text-text">“{opening}{inClip.length > 14 ? '…' : ''}”</span></p>
            </div>
          )}

          {fixes.length > 0 && (
            <ul className="space-y-2">
              {fixes.map((f) => (
                <li key={f.problem} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-black/20 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-text">{f.problem}</span>
                    <span className="block text-xs text-text-dim">{f.why}</span>
                  </span>
                  {f.run && f.label && <button type="button" onClick={f.run} className="shrink-0 rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-black">{f.label}</button>}
                </li>
              ))}
            </ul>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-muted">Text hook <span className="font-normal text-text-dim">· big words on screen for the first 2.5 s (not the title)</span></p>
            <div className="flex gap-2">
              <input value={hookText} onChange={(e) => setHookText(e.target.value)} aria-label="Text hook"
                className="h-8 min-w-0 flex-1 rounded-md bg-white/5 px-2.5 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-white/30" />
              {hookOverlay ? <>
                <button type="button" onClick={() => setTextHook(true)} disabled={hookText.trim() === hookOverlay.text} className="shrink-0 rounded-md px-2.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-40">Update</button>
                <button type="button" onClick={() => setTextHook(false)} className="shrink-0 rounded-md px-2.5 text-xs text-text-muted hover:text-error">Remove</button>
              </> : (
                <button type="button" onClick={() => setTextHook(true)} className="flex shrink-0 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5"><Type className="h-3.5 w-3.5" /> Add</button>
              )}
            </div>
          </div>

          {takes.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-text-muted">Other versions of this clip <span className="font-normal text-text-dim">· same moment, different start or end</span></p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {takes.map((t) => {
                  const cur = isCurrent(t.start, t.end);
                  const first = (words ?? []).filter((w) => w.t0 >= t.start - 0.05).sort((a, b) => a.t0 - b.t0).slice(0, 6).map((w) => w.text.trim()).join(' ');
                  return (
                    <button key={t.id} type="button" aria-pressed={cur} onClick={() => apply(t.start, t.end)}
                      className={cn('rounded-lg px-3 py-2 text-left ring-1 transition-colors', cur ? 'bg-accent/10 ring-accent/70' : 'ring-white/10 hover:ring-white/25')}>
                      <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-text">
                        <span className="flex items-center gap-1">{cur && <Check className="h-3.5 w-3.5 text-accent" />}{t.id === 'current' ? 'As found' : t.label}</span>
                        <span className="tabular-nums text-xs font-normal text-text-dim">{Math.round(t.end - t.start)} s</span>
                      </span>
                      <span className="block truncate text-xs text-text-dim">{t.id === 'current' ? 'The cut the AI picked' : t.note}</span>
                      {first && <span className="mt-0.5 block truncate text-[11px] italic text-text-dim">“{first}…”</span>}
                    </button>
                  );
                })}
              </div>
              {clip.edits?.takeBase && !isCurrent(clip.edits.takeBase.start, clip.edits.takeBase.end) && (
                <button type="button" onClick={() => apply(clip.edits!.takeBase!.start, clip.edits!.takeBase!.end)}
                  className="flex items-center gap-1 text-xs text-text-muted hover:text-text"><Undo2 className="h-3 w-3" /> Back to the cut the AI picked</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
