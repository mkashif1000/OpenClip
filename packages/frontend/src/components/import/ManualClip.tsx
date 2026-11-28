import { useEffect, useState } from 'react';
import {
  Scissors, Clapperboard,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { useStyleStore } from '@/stores/styleStore';
import type { AutoLength } from '@/services/autoEdit';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useUIStore } from '@/stores/uiStore';

const fmt = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};
/** "1:05", "65", "1:02:03" → seconds (null if unreadable). */
const parse = (t: string): number | null => {
  const parts = t.trim().split(':').map((p) => p.trim());
  if (!parts.length || parts.some((p) => p === '' || !/^\d+(\.\d+)?$/.test(p))) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
};

/**
 * Skip the AI: turn the whole video (or a part you choose) into one clip and
 * go straight to editing it. Captions come from the transcript.
 */
export function ManualClip({ open = false }: { open?: boolean } = {}) {
  const project = useProjectStore((s) => s.currentProject);
  const addClip = useClipStore((s) => s.addClip);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const [length, setLength] = useState<number | null>(project?.video_file?.duration ?? null);
  const [from, setFrom] = useState('0:00');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<AutoLength>('full');
  const [status, setStatus] = useState<string | null>(null);
  const [hasAi, setHasAi] = useState(false);
  useEffect(() => { void import('@/services/openRouter').then((m) => setHasAi(m.hasOpenRouter())); }, []);

  // No length stored with the video: use where the transcript ends.
  useEffect(() => {
    if (length || !project?.srt_file?.path) return;
    void import('@/services/clipDetector').then(async ({ readSrtEntries }) => {
      const { timeToSeconds } = await import('@viral-clipper/shared/utils');
      const entries = await readSrtEntries(project.srt_file!.path);
      const end = entries.length ? timeToSeconds(entries[entries.length - 1].end) : 0;
      if (end > 0) setLength(end);
    }).catch(() => {});
  }, [length, project?.srt_file?.path]);
  useEffect(() => { if (length && !to) setTo(fmt(length)); }, [length, to]);

  /** Make the clip (whole range, or the AI's shorter cut); with `auto`, also clean up and add B-roll. */
  const start = async (auto: boolean) => {
    setError(null);
    const s = parse(from), e = parse(to);
    if (s == null || e == null) { setError('Write times like 1:30 or 90.'); return; }
    const end = length ? Math.min(length, e) : e;
    if (end - s < 1) { setError('The end needs to be at least a second after the start.'); return; }
    const srt = project?.srt_file?.path;
    setBusy(true);
    try {
      let name = project?.video_file?.filename?.replace(/\.[^.]+$/, '') || 'My clip';
      let range = { start: s, end };
      let cuts: Array<{ start: number; end: number }> = [];
      if (mode !== 'full' && srt) {
        const { planShorterCut, gapsBetween } = await import('@/services/autoEdit');
        const plan = await planShorterCut({ srtFileId: srt, length: mode, onStatus: setStatus });
        const keeps = plan.keeps.filter((k) => k.end > s && k.start < end).map((k) => ({ start: Math.max(s, k.start), end: Math.min(end, k.end) }));
        if (!keeps.length) throw new Error('The AI’s picks were outside the range you chose.');
        range = { start: keeps[0].start, end: keeps[keeps.length - 1].end };
        cuts = gapsBetween(keeps);
        if (plan.title) name = plan.title;
      }
      setStatus('Making the clip…');
      const id = await addClip({ title: name, start_time: range.start, end_time: range.end });
      if (!id) throw new Error('Couldn’t make the clip.');
      const store = useClipStore.getState();
      if (cuts.length) await store.updateClipEdits(id, { cutRanges: cuts });
      if (auto) {
        // Clean sound and tight pacing for the whole project.
        useStyleStore.getState().setExportSettings({ remove_silences: true, clean_audio: true, normalize_audio: true });
        setStatus('Adding B-roll…');
        try {
          const clip = useClipStore.getState().clips.find((c) => c.clip_id === id);
          const exp = useStyleStore.getState().styles.export;
          if (clip && project) {
            const { generateAutoBroll } = await import('@/services/brollAuto');
            const { isPortraitFormat } = await import('@/types');
            const res = await generateAutoBroll({ project, clip, vertical: isPortraitFormat(exp.format), density: exp.broll_density, transition: exp.broll_transition, grade: exp.broll_grade, onStatus: setStatus });
            if (res.items.length) await store.updateClipEdits(id, { brolls: res.items });
          }
        } catch (err) { console.warn('Auto edit: B-roll skipped:', err); }
      }
      useClipStore.getState().selectClip(id);
      setActiveTab('edit');
    } catch (err) {
      console.error('Making the clip failed:', err);
      setError((err as Error)?.message || 'Couldn’t make the clip. Try again.');
    } finally { setBusy(false); setStatus(null); }
  };

  const field = 'w-24 rounded-lg bg-black/30 px-2.5 py-1.5 font-mono text-sm text-text ring-1 ring-white/10 focus:outline-none focus:ring-white/30';
  return (
    <details className="advanced-json-import" data-testid="manual-clip" open={open || undefined}>
      <summary>Or skip clip finding: auto edit, or edit it yourself</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs leading-5 text-text-muted">
          Turn the whole video (or the part you choose) into one edit and open it in Edit. Captions come from your transcript.
        </p>
        <div role="radiogroup" aria-label="Length" className="flex flex-wrap gap-1.5">
          {([['full', 'Whole video'], ['cut', '3–5 min cut'], ['highlight', '60–90 s highlight']] as const).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id} disabled={id !== 'full' && !hasAi}
              onClick={() => setMode(id)} title={id !== 'full' && !hasAi ? 'Needs a free AI key (Settings → AI chat)' : undefined}
              className={cn('rounded-full px-3 py-1.5 text-xs font-medium ring-1 disabled:opacity-40', mode === id ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
              {label}
            </button>
          ))}
        </div>
        {mode !== 'full' && <p className="text-[11px] text-text-dim">The AI keeps the best parts in order, opening on a hook, and joins them with cuts. You can bring parts back in Edit.</p>}
        {!hasAi && <p className="text-[11px] text-text-dim">Shorter cuts need a free AI key (Settings → AI chat).</p>}
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-[11px] text-text-dim">
            <span className="block">From</span>
            <input value={from} onChange={(e) => setFrom(e.target.value)} className={field} aria-label="Clip start" inputMode="decimal" />
          </label>
          <label className="space-y-1 text-[11px] text-text-dim">
            <span className="block">To</span>
            <input value={to} onChange={(e) => setTo(e.target.value)} className={field} aria-label="Clip end" inputMode="decimal" placeholder="end" />
          </label>
          {length != null && (
            <button type="button" onClick={() => { setFrom('0:00'); setTo(fmt(length)); }} className="pb-2 text-[11px] text-text-muted underline-offset-2 hover:text-text hover:underline">
              Whole video ({fmt(length)})
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void start(true)} disabled={busy || !project}
            className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-black disabled:opacity-50">
            <Clapperboard className="h-4 w-4" /> Auto edit
          </button>
          <button type="button" onClick={() => void start(false)} disabled={busy || !project}
            className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium text-text ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-50">
            <Scissors className="h-4 w-4" /> Edit it myself
          </button>
        </div>
        <p className="text-[11px] text-text-dim">
          {status ?? 'Auto edit also removes silences and filler words, cleans up the voice, evens the loudness (for this project) and adds B-roll.'}
        </p>
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
      </div>
    </details>
  );
}
