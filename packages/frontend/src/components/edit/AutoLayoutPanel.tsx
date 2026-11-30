import { Check, Loader2, Pencil, RotateCcw } from 'lucide-react';
import { screenAreaForCameraShare, screenSplitOf, type AutoLayout, type LayoutSegment } from '@viral-clipper/shared/rendering/geometry';
import { useProjectStore } from '@/stores/projectStore';
import { cn } from '@/lib/cn';
import { useStyleStore } from '@/stores/styleStore';
import { AUTO_LAYOUT_NAMES, AUTO_LAYOUT_OPTIONS, autoLayoutChoices, autoLayoutPatch } from '@/lib/autoLayouts';
import { runLayoutCheck, useLayoutCheck } from '@/stores/layoutCheckStore';
import { ModelNeeded } from '@/components/models/ModelControls';
import { FACE_MODEL } from '@/services/modelManager';
import type { ClipData } from '@/types';

/** A tiny 9:16 drawing of a layout's panes. */
export function LayoutGlyph({ id, className }: { id: AutoLayout; className?: string }) {
  const pane = 'rounded-[2px] bg-current';
  const body = (() => {
    switch (id) {
      case 'split-2h': return <><div className={cn(pane, 'flex-1 opacity-70')} /><div className={cn(pane, 'flex-1 opacity-40')} /></>;
      case 'split-3': return <><div className={cn(pane, 'flex-1 opacity-70')} /><div className="flex flex-1 gap-[2px]"><div className={cn(pane, 'flex-1 opacity-50')} /><div className={cn(pane, 'flex-1 opacity-35')} /></div></>;
      case 'split-4': return <div className="grid flex-1 grid-cols-2 gap-[2px]"><div className={cn(pane, 'opacity-70')} /><div className={cn(pane, 'opacity-55')} /><div className={cn(pane, 'opacity-45')} /><div className={cn(pane, 'opacity-35')} /></div>;
      case 'screen': return <><div className={cn(pane, 'h-[30%] opacity-35')} /><div className={cn(pane, 'flex-1 opacity-70')} /></>;
      case 'gameplay': return <><div className={cn(pane, 'mx-auto h-[30%] w-[64%] opacity-70')} /><div className={cn(pane, 'flex-1 opacity-35')} /></>;
      default: return <div className={cn(pane, 'flex-1 opacity-60')} />;
    }
  })();
  return <span aria-hidden="true" className={cn('flex aspect-[9/16] flex-col gap-[2px] rounded-[4px] bg-black/40 p-[3px]', className)}>{body}</span>;
}

/**
 * "Which layouts do your videos have?" Picked once (remembered for new
 * projects); every clip then switches between them by itself.
 * The same setting is shown on the Get clips card, in Edit and in Export.
 */
export function AutoLayoutChoices({ disabled, className, compact }: { disabled?: boolean; className?: string; /** Narrow side panel: three per row. */ compact?: boolean }) {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const list = autoLayoutChoices(exp);
  const toggle = (id: (typeof list)[number]) => {
    // Read the latest setting: two quick taps must both count.
    const now = autoLayoutChoices(useStyleStore.getState().styles.export);
    setExportSettings(autoLayoutPatch(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  };
  const tile = 'relative flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 text-center text-xs font-medium';
  return (
    <div className={cn('space-y-2', className)}>
      <div role="group" aria-label="Layouts in your videos" className={cn('grid grid-cols-3 gap-1.5', !compact && 'sm:grid-cols-6')}>
        <div className={cn(tile, 'border-white/8 bg-white/[.02] text-text-muted')} title="Always on: one person full screen">
          <LayoutGlyph id="fill" className="w-5 text-text-muted" />
          <span>1 person</span>
          <span className="text-[11px] font-normal text-text-dim">Always on</span>
        </div>
        {AUTO_LAYOUT_OPTIONS.map((o) => {
          const on = list.includes(o.id);
          return (
            <button key={o.id} type="button" aria-pressed={on} disabled={disabled} title={o.hint} onClick={() => toggle(o.id)}
              className={cn(tile, 'transition-colors disabled:opacity-50',
                on ? 'border-accent bg-accent/10 text-text' : 'border-white/10 bg-white/[.03] text-text-muted hover:border-white/25 hover:text-text')}>
              {on && <Check className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-accent" aria-hidden="true" />}
              <LayoutGlyph id={o.id} className={cn('w-5', on ? 'text-accent' : 'text-text-muted')} />
              <span>{o.label}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[12px] leading-5 text-text-dim">
        Pick the layouts your videos have. Each clip switches between them by itself, even in the middle of a clip.
        {list.includes('screen') && list.includes('gameplay') && ' When a corner camera shows, it’s treated as a screen share.'}
      </p>
      {list.length > 0 && <ModelNeeded model={FACE_MODEL} />}
    </div>
  );
}

const fmt = (sec: number) => {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};
const ALL: AutoLayout[] = ['fill', 'split-2h', 'split-3', 'split-4', 'screen', 'gameplay'];

/**
 * Edit → Layout → Auto: the stretches found in this clip. Each can switch to
 * another layout, and its boxes (the host's camera, each person) can be moved
 * or resized for this clip.
 */
export function AutoLayoutSegments({ clip, onSeek, onAdjust, onChange }: {
  clip: ClipData;
  onSeek: (srcSec: number) => void;
  onAdjust: (index: number) => void;
  onChange: (segments: LayoutSegment[]) => void;
}) {
  const exp = useStyleStore((s) => s.styles.export);
  const choices = autoLayoutChoices(exp);
  const progress = useLayoutCheck((s) => s.progress[clip.clip_id]);
  const error = useLayoutCheck((s) => s.error[clip.clip_id]);
  const segments = (clip.edits?.layoutSegments ?? []).filter((s) => s.end > clip.start_time && s.start < clip.end_time);
  const busy = progress !== undefined;
  const vf = useProjectStore((s) => s.currentProject?.video_file);
  const aspect = vf?.width && vf?.height ? vf.width / vf.height : 16 / 9;
  return (
    <section aria-label="Automatic layout" className="space-y-3 rounded-xl border border-white/10 bg-white/[.03] p-3.5">
      <div>
        <h3 className="text-sm font-medium text-text">Layouts in your videos</h3>
        <p className="mt-0.5 text-[13px] leading-5 text-text-muted">Same choice for every clip.</p>
      </div>
      <AutoLayoutChoices disabled={busy} compact />
      <div className="flex items-center justify-between gap-2 border-t border-white/[.07] pt-3">
        <h3 className="text-sm font-medium text-text">In this clip</h3>
        <button type="button" onClick={() => void runLayoutCheck(clip.clip_id)} disabled={busy || !choices.length}
          className="flex min-h-9 items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-xs text-text-muted hover:bg-white/8 hover:text-text disabled:opacity-40">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
          {busy ? `Checking ${Math.round((progress ?? 0) * 100)}%` : 'Check again'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-error">{error}</p>}
      {!choices.length ? (
        <p className="text-[13px] leading-5 text-text-dim">Pick at least one layout above. Until then the clip stays one person full screen.</p>
      ) : !busy && clip.edits?.layoutSegments !== undefined && !segments.length ? (
        <p className="text-[13px] leading-5 text-text-dim">One person full screen the whole clip.</p>
      ) : (
        <ol className="space-y-1.5">
          {segments.map((sg) => {
            const index = (clip.edits?.layoutSegments ?? []).indexOf(sg);
            const start = Math.max(sg.start, clip.start_time), end = Math.min(sg.end, clip.end_time);
            return (
              <li key={`${sg.start}-${sg.layout}`} className="rounded-lg bg-black/20 p-2 ring-1 ring-white/[.06]">
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => onSeek(start + 0.05)} title="Play from here"
                    className="min-h-10 text-left text-xs text-text-muted hover:text-text">
                    <span className="font-mono tabular-nums">{fmt(start - clip.start_time)}–{fmt(end - clip.start_time)}</span>
                    <span className="ml-2 font-medium text-text">{AUTO_LAYOUT_NAMES[sg.layout]}</span>
                    {sg.edited && <span className="ml-1.5 text-text-dim">· adjusted</span>}
                  </button>
                  {(
                    <button type="button" onClick={() => onAdjust(index)}
                      className="flex min-h-10 items-center gap-1 rounded-md bg-white px-2.5 text-xs font-semibold text-black hover:bg-accent-hover">
                      <Pencil className="h-3 w-3" /> Move boxes
                    </button>
                  )}
                </div>
                {sg.layout === 'screen' && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-text-muted">
                    <span className="shrink-0">Camera size</span>
                    <input type="range" min={38} max={72} step={1} value={Math.round((1 - screenSplitOf(sg, aspect)) * 100)}
                      aria-label="Camera size" className="min-w-0 flex-1 accent-[var(--color-accent)]"
                      onChange={(e) => {
                        // A smaller camera = a narrower slice of the screen (shown whole, never zoomed).
                        const all = [...(clip.edits?.layoutSegments ?? [])];
                        const area = screenAreaForCameraShare(sg.crops?.[0] ?? { x: 0, y: 0, w: 1, h: 1 }, Number(e.target.value) / 100, aspect);
                        all[index] = { ...sg, crops: [area, sg.crops?.[1] ?? { x: 0.02, y: 0.6, w: 0.35, h: 0.37 }], edited: true };
                        onChange(all);
                      }} />
                    <span className="w-9 shrink-0 text-right font-mono tabular-nums">{Math.round((1 - screenSplitOf(sg, aspect)) * 100)}%</span>
                  </label>
                )}
                <div role="radiogroup" aria-label={`Layout from ${fmt(start - clip.start_time)}`} className="mt-1.5 flex flex-wrap gap-1">
                  {ALL.map((l) => (
                    <button key={l} type="button" role="radio" aria-checked={sg.layout === l} title={AUTO_LAYOUT_NAMES[l]}
                      aria-label={AUTO_LAYOUT_NAMES[l]}
                      onClick={() => {
                        if (l === sg.layout) return;
                        const all = [...(clip.edits?.layoutSegments ?? [])];
                        all[index] = { start: sg.start, end: sg.end, layout: l, edited: true };
                        onChange(all);
                      }}
                      className={cn('flex h-10 w-10 items-center justify-center rounded-md ring-1',
                        sg.layout === l ? 'bg-accent/15 text-accent ring-accent' : 'text-text-dim ring-white/10 hover:text-text')}>
                      <LayoutGlyph id={l} className="w-3.5" />
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
          {busy && !segments.length && <li className="text-[13px] text-text-dim">Looking at the clip…</li>}
        </ol>
      )}
    </section>
  );
}
