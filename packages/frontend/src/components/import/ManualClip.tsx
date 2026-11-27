import { useEffect, useState } from 'react';
import { Scissors } from 'lucide-react';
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
export function ManualClip() {
  const project = useProjectStore((s) => s.currentProject);
  const addClip = useClipStore((s) => s.addClip);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const [length, setLength] = useState<number | null>(project?.video_file?.duration ?? null);
  const [from, setFrom] = useState('0:00');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const start = async () => {
    setError(null);
    const s = parse(from), e = parse(to);
    if (s == null || e == null) { setError('Write times like 1:30 or 90.'); return; }
    const end = length ? Math.min(length, e) : e;
    if (end - s < 1) { setError('The end needs to be at least a second after the start.'); return; }
    setBusy(true);
    try {
      const name = project?.video_file?.filename?.replace(/\.[^.]+$/, '') || 'My clip';
      const id = await addClip({ title: name, start_time: s, end_time: end });
      if (id) useClipStore.getState().selectClip(id);
      setActiveTab('edit');
    } catch (err) {
      console.error('Making the clip failed:', err);
      setError('Couldn’t make the clip. Try again.');
    } finally { setBusy(false); }
  };

  const field = 'w-24 rounded-lg bg-black/30 px-2.5 py-1.5 font-mono text-sm text-text ring-1 ring-white/10 focus:outline-none focus:ring-white/30';
  return (
    <details className="advanced-json-import" data-testid="manual-clip">
      <summary>Or skip the AI and edit it yourself</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs leading-5 text-text-muted">
          Make one clip from the whole video, or from the part you choose, and open it in Edit. Captions come from your transcript. You can trim it there.
        </p>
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
        <button type="button" onClick={() => void start()} disabled={busy || !project}
          className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-medium text-text ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-50">
          <Scissors className="h-4 w-4" /> {busy ? 'Making the clip…' : 'Edit it myself'}
        </button>
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
      </div>
    </details>
  );
}
