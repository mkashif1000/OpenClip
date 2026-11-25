import { memo, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Redo2, Undo2, Loader2 } from 'lucide-react';
import { RemotionPreview } from '@/components/player/RemotionPreview';
import { TemplateSample } from '@/components/styles/TemplateSample';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { opfsGetBlobUrl } from '@/services/opfs';
import { computeOutputDims } from '@/lib/outputDims';
import { cn } from '@/lib/cn';
import { DEFAULT_SUBTITLE_STYLE, DEFAULT_TITLE_STYLE, type ClipData } from '@/types';
import type { StudioHistory } from './useStudioHistory';

function useMediaUrl(id?: string | null) {
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    let cancelled = false; let made: string | undefined;
    setUrl(undefined);
    if (id) void opfsGetBlobUrl(id).then((u) => { made = u; if (cancelled) URL.revokeObjectURL(u); else setUrl(u); }).catch(() => {});
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url;
}

export function StudioPreview({ clips, clip, onClip, history }: {
  clips: ClipData[]; clip: ClipData | null; onClip: (id: string) => void; history: StudioHistory;
}) {
  const project = useProjectStore((s) => s.currentProject);
  const styles = useStyleStore((s) => s.styles);
  const [comparing, setComparing] = useState(false);
  const videoUrl = useMediaUrl(project?.video_file?.path);
  const logoUrl = useMediaUrl(project?.logo_config?.file_id);
  const music = project?.music_tracks?.find((t) => t.selected);
  const musicUrl = useMediaUrl(music?.path);
  const dims = computeOutputDims(styles.export, project?.video_file?.width, project?.video_file?.height);
  const idx = clip ? clips.findIndex((c) => c.clip_id === clip.clip_id) : -1;
  const vertical = dims.height > dims.width;

  return (
    <div className="flex h-full min-h-0 flex-col items-center gap-3">
      <div className="flex w-full items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <button type="button" aria-label="Previous clip" disabled={idx <= 0} onClick={() => onClip(clips[idx - 1].clip_id)}
            className="rounded-lg p-1.5 text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
          <p className="min-w-0 truncate text-[13px] text-text-muted" title={clip?.title}>
            {clip ? <><span className="tabular-nums text-text-dim">{idx + 1}/{clips.length}</span> <span className="text-text">{clip.edits?.customTitle ?? clip.title}</span></> : 'Sample preview'}
          </p>
          <button type="button" aria-label="Next clip" disabled={idx < 0 || idx >= clips.length - 1} onClick={() => onClip(clips[idx + 1].clip_id)}
            className="rounded-lg p-1.5 text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={() => void history.undo()}
            className="rounded-lg p-2 text-text-muted ring-1 ring-white/10 hover:text-text disabled:opacity-30"><Undo2 className="h-4 w-4" /></button>
          <button type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.canRedo} onClick={() => void history.redo()}
            className="rounded-lg p-2 text-text-muted ring-1 ring-white/10 hover:text-text disabled:opacity-30"><Redo2 className="h-4 w-4" /></button>
        </div>
      </div>

      <div className={cn('relative min-h-0 overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/10', vertical ? 'h-full max-h-full' : 'w-full')}
        style={{ aspectRatio: `${dims.width}/${dims.height}`, maxWidth: '100%' }}>
        {project?.video_file && clip ? (
          videoUrl ? (
            <StudioPlayer clip={clip} videoUrl={videoUrl} width={dims.width} height={dims.height} comparing={comparing}
              logoUrl={logoUrl} musicUrl={musicUrl} musicVolume={music?.volume}
              sourceAspect={project.video_file.width && project.video_file.height ? project.video_file.width / project.video_file.height : undefined} />
          ) : <div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-text-dim" aria-label="Loading preview" /></div>
        ) : (
          <TemplateSample styles={comparing ? { ...styles, subtitle: DEFAULT_SUBTITLE_STYLE, title: DEFAULT_TITLE_STYLE } : styles}
            title="Your next clip starts here" colors={[0, 0, 1, 0, 0]}
            layout={(clip?.edits?.layout as 'standard') ?? 'standard'} width={dims.width} height={dims.height} />
        )}
        {styles.export.show_safe_zones && <div aria-hidden className="pointer-events-none absolute inset-[8%_7%] rounded border border-dashed border-white/45" />}
      </div>

      <div className="flex items-center gap-3 text-xs text-text-dim">
        <button type="button" aria-pressed={comparing}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setComparing(true); }}
          onPointerUp={() => setComparing(false)} onPointerCancel={() => setComparing(false)} onLostPointerCapture={() => setComparing(false)}
          onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setComparing(true); } }} onKeyUp={() => setComparing(false)}
          className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 ring-1 select-none touch-none', comparing ? 'bg-white text-black ring-white' : 'ring-white/10 hover:text-text')}>
          <Eye className="h-3.5 w-3.5" /> {comparing ? 'Plain captions' : 'Hold to compare'}
        </button>
        <span className="tabular-nums">{dims.width}×{dims.height}</span>
        <span>Saved automatically</span>
      </div>
      {!project?.video_file && <p className="text-center text-xs text-text-dim">Add a video in Import to preview your own clips.</p>}
    </div>
  );
}

const StudioPlayer = memo(function StudioPlayer({ clip, videoUrl, width, height, comparing, logoUrl, musicUrl, musicVolume, sourceAspect }: {
  clip: ClipData; videoUrl: string; width: number; height: number; comparing: boolean;
  logoUrl?: string; musicUrl?: string; musicVolume?: number; sourceAspect?: number;
}) {
  const project = useProjectStore((s) => s.currentProject);
  const exp = useStyleStore((s) => s.styles.export);
  const edits = clip.edits;
  const layout = edits?.layout;
  const split = (layout === 'pip' && !edits?.pipConfig) || layout === 'gameplay' || layout === 'split-2v'
    || layout === 'split-2h' || layout === 'split-3' || layout === 'split-4' ? layout : undefined;
  const previewClip = edits?.customTitle != null ? { ...clip, title: edits.customTitle } : clip;
  return (
    <RemotionPreview
      key={clip.clip_id}
      clip={previewClip}
      videoSegmentUrl={videoUrl}
      width={width}
      height={height}
      {...(comparing ? { overrideSubtitle: DEFAULT_SUBTITLE_STYLE, overrideTitle: DEFAULT_TITLE_STYLE } : {})}
      musicSrc={musicUrl}
      musicVolume={musicVolume}
      logoSrc={logoUrl}
      logoX={project?.logo_config?.x}
      logoY={project?.logo_config?.y}
      logoSize={project?.logo_config?.size}
      logoOpacity={project?.logo_config?.opacity}
      overridePip={layout === 'pip' && edits?.pipConfig ? edits.pipConfig : undefined}
      splitLayout={split}
      sourceAspect={sourceAspect}
      regionCrops={edits?.regionCrops}
      splitRange={edits?.layoutRange ?? null}
      titleFontName={edits?.titleFont}
      titleWordColors={edits?.titleColors}
      boxed={layout === 'boxed'}
      frame={{ style: exp.frame ?? 'none', name: exp.frame_name, handle: exp.frame_handle, verified: exp.frame_verified, bg: exp.frame_bg }}
      boxRadiusPx={exp.box_radius}
      boxWidthPct={exp.box_width}
      boxHeightPct={exp.box_height}
      boxYPct={exp.box_y}
      controls
      autoPlay={false}
      initialSec={Math.min(1.2, clip.duration / 3)}
      loop
    />
  );
});
