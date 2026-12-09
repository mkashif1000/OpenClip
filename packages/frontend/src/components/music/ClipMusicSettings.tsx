import { NumberControl } from '@/components/styles/EditorControls';
import { Segmented } from '@/components/studio/controls';
import { useStyleStore } from '@/stores/styleStore';
import { musicDuckOf, musicRangeOf } from '@/lib/musicPlan';
import { useResolvedMusic } from '@/lib/music';
import { useProjectStore } from '@/stores/projectStore';
import type { ClipData, ClipEdits, MusicClipSettings, MusicDuck } from '@/types';

/** How the music plays in this clip: when, fades, and lowering it while someone talks. */
export function ClipMusicSettings({ clip, updateEdits }: { clip: ClipData; updateEdits: (patch: Partial<ClipEdits>) => Promise<void> | void }) {
  const exp = useStyleStore((s) => s.styles.export);
  const project = useProjectStore((s) => s.currentProject);
  const playing = useResolvedMusic(exp, project?.music_tracks, clip.edits?.musicTrack, clip.clip_id);
  const m = clip.edits?.music ?? {};
  const set = (patch: Partial<MusicClipSettings>) => {
    const next = { ...m, ...patch };
    for (const k of Object.keys(next) as Array<keyof MusicClipSettings>) if (next[k] === undefined) delete next[k];
    void updateEdits({ music: Object.keys(next).length ? next : undefined });
  };
  const r = musicRangeOf(clip);
  const custom = m.start != null || m.end != null;
  const len = r.end - r.start;
  const fmt = (t: number) => `${(t - clip.start_time).toFixed(1)}s`;
  return (
    <div className="space-y-3 rounded-xl bg-black/20 p-3 ring-1 ring-white/[0.07]" data-testid="clip-music-settings">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-text">In this clip</p>
        {custom && (
          <button type="button" onClick={() => set({ start: undefined, end: undefined })} className="text-[11px] text-text-muted underline-offset-2 hover:text-text hover:underline">
            Play the whole clip
          </button>
        )}
      </div>
      <p className="text-[11px] text-text-dim">
        Plays {fmt(r.start)} – {fmt(r.end)} ({len.toFixed(1)}s). Drag the ends of the music bar on the timeline to change it.
      </p>
      {playing.kind !== 'none' && (() => {
        const kitVol = playing.volume;
        const vol = Math.round((m.volume ?? kitVol) * 100);
        return (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor={`music-vol-${clip.clip_id}`} className="font-medium text-text">Volume</label>
              {m.volume != null
                ? <button type="button" onClick={() => set({ volume: undefined })} className="text-[11px] text-text-muted underline-offset-2 hover:text-text hover:underline">Back to the brand kit ({Math.round(kitVol * 100)}%)</button>
                : <span className="text-[11px] text-text-dim">The brand kit’s volume</span>}
            </div>
            <div className="flex items-center gap-3">
              <input id={`music-vol-${clip.clip_id}`} type="range" min={0} max={100} step={1} value={vol}
                onChange={(e) => set({ volume: Number(e.target.value) / 100 })}
                className="min-w-0 flex-1 accent-[var(--color-accent)]" />
              <span className="w-10 text-right font-mono text-xs tabular-nums text-text">{vol}%</span>
            </div>
          </div>
        );
      })()}
      <div className="grid grid-cols-2 gap-3">
        <NumberControl label="Fade in" value={m.fadeIn ?? 0} min={0} max={Math.max(0, Math.min(10, len / 2))} step={0.5} unit="s"
          onChange={(v) => set({ fadeIn: v || undefined })} />
        <NumberControl label="Fade out" value={m.fadeOut ?? 0} min={0} max={Math.max(0, Math.min(10, len / 2))} step={0.5} unit="s"
          onChange={(v) => set({ fadeOut: v || undefined })} />
      </div>
      <Segmented<MusicDuck> label="Lower the music while someone talks" size="sm" value={musicDuckOf(clip, exp)}
        options={[{ value: 'off', label: 'Off' }, { value: 'light', label: 'Light' }, { value: 'medium', label: 'Medium' }, { value: 'strong', label: 'Strong' }]}
        onChange={(v) => set({ duck: v })} />
    </div>
  );
}
