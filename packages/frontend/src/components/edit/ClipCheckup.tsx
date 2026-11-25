import { useMemo, useState } from 'react';
import { ChevronDown, Type, Undo2, Zap } from 'lucide-react';
import { checkHook, takesFor, type Word } from '@/lib/clipCheckup';
import { cn } from '@/lib/cn';
import type { ClipData, ClipEdits } from '@/types';

/**
 * Under the preview: how strong is this clip's opening, and quick alternative
 * cuts of the same moment (tighter, hook first, longer payoff). Runs locally
 * on the word timings; nothing is sent anywhere.
 */
export function ClipCheckup({ clip, words, videoDuration, onSetRange, updateEdits, onSeek }: {
  clip: ClipData; words: Word[] | null; videoDuration: number;
  onSetRange: (start: number, end: number) => void;
  updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>;
  onSeek: (sec: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const report = useMemo(() => (words?.length ? checkHook(words, clip.start_time, clip.end_time) : null), [words, clip.start_time, clip.end_time]);
  const base = clip.edits?.takeBase ?? { start: clip.start_time, end: clip.end_time };
  const takes = useMemo(() => (words?.length ? takesFor(words, base.start, base.end, videoDuration) : []), [words, base.start, base.end, videoDuration]);
  if (!report) return null;

  const tone = report.score >= 80 && !report.issues.length ? 'good' : report.score >= 50 ? 'ok' : 'weak';
  const apply = (start: number, end: number) => {
    if (!clip.edits?.takeBase) void updateEdits({ takeBase: { start: clip.start_time, end: clip.end_time } });
    onSetRange(start, end);
    onSeek(start);
  };
  const isCurrent = (s: number, e: number) => Math.abs(s - clip.start_time) < 0.05 && Math.abs(e - clip.end_time) < 0.05;
  const hookText = clip.hook_text || clip.edits?.customTitle || clip.title;
  const hasTextHook = (clip.edits?.textOverlays ?? []).some((o) => o.id === 'hook');

  return (
    <div className="rounded-xl bg-white/[0.03] ring-1 ring-white/[0.07]">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
        <span className={cn('flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-xs font-bold tabular-nums',
          tone === 'good' ? 'bg-success/15 text-success' : tone === 'ok' ? 'bg-accent/15 text-accent' : 'bg-error/15 text-error')}>{report.score}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-text">Hook {tone === 'good' ? 'looks strong' : tone === 'ok' ? 'could be stronger' : 'is weak'}</span>
          <span className="block truncate text-xs text-text-dim">{report.issues[0] ?? 'Starts fast and to the point.'}{takes.length > 1 ? ` · ${takes.length - 1} other takes` : ''}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-dim transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-3 border-t border-white/[0.06] px-3 pb-3 pt-2.5">
          {report.issues.length > 0 && (
            <ul className="space-y-1 text-xs text-text-muted">{report.issues.map((i) => <li key={i}>• {i}</li>)}</ul>
          )}
          <div className="flex flex-wrap gap-2">
            {report.betterStart && (
              <button type="button" onClick={() => apply(report.betterStart!.t, clip.end_time)}
                className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black">
                <Zap className="h-3.5 w-3.5" aria-hidden="true" /> Start on “{report.betterStart.text.slice(0, 32)}…”
              </button>
            )}
            <button type="button" disabled={hasTextHook}
              onClick={() => void updateEdits({ textOverlays: [...(clip.edits?.textOverlays ?? []),
                { id: 'hook', text: hookText, start: clip.start_time, end: clip.start_time + 2.5, y: 34, look: 'pill' }] })}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-40"
              title={`Shows “${hookText}” for the first 2.5 seconds`}>
              <Type className="h-3.5 w-3.5" aria-hidden="true" /> {hasTextHook ? 'Text hook added' : 'Add a text hook'}
            </button>
          </div>

          {takes.length > 1 && (
            <div className="space-y-1.5">
              <p className="text-xs text-text-muted">Other takes of this moment</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {takes.map((t) => (
                  <button key={t.id} type="button" aria-pressed={isCurrent(t.start, t.end)} onClick={() => apply(t.start, t.end)}
                    className={cn('rounded-lg px-3 py-2 text-left ring-1 transition-colors',
                      isCurrent(t.start, t.end) ? 'bg-accent/10 ring-accent/70' : 'ring-white/10 hover:ring-white/25')}>
                    <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-text">
                      {t.id === 'current' ? 'Original' : t.label}
                      <span className="tabular-nums text-xs font-normal text-text-dim">{Math.round(t.end - t.start)} s</span>
                    </span>
                    <span className="block truncate text-xs text-text-dim">{t.note}</span>
                  </button>
                ))}
              </div>
              {clip.edits?.takeBase && !isCurrent(clip.edits.takeBase.start, clip.edits.takeBase.end) && (
                <button type="button" onClick={() => apply(clip.edits!.takeBase!.start, clip.edits!.takeBase!.end)}
                  className="flex items-center gap-1 text-xs text-text-muted hover:text-text"><Undo2 className="h-3 w-3" /> Back to the original cut</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
