import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
const TemplateHoverPreviewLazy = lazy(() => import('./TemplateHoverPreview'));
function TemplateHoverPreview({ template }: { template: PodcastTemplate }) { return <Suspense fallback={null}><TemplateHoverPreviewLazy template={template} /></Suspense>; }
import { getProjectFrame, getSampleFrame, SAMPLE_CAPTION, SAMPLE_TITLE, type SampleFrame } from '@/services/sampleFrame';
import { autoTitleColors } from '@/lib/titleColors';
import { Check, Settings2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { emphasisFonts } from '@viral-clipper/shared/rendering/subtitleConfig';
import type { PodcastTemplate } from '@/data/premadeTemplates';

/** Shared gallery presentation for the Advanced and Quick workspaces. */
export function TemplateGalleryCard({ template, onClick, selected, disabled, label, style, onSettings }: {
  template: PodcastTemplate;
  onClick: () => void;
  selected?: boolean;
  disabled?: boolean;
  label?: string;
  style?: CSSProperties;
  /** Show a gear that opens this template's settings. */
  onSettings?: () => void;
}) {
  const [hover, setHover] = useState(false);
  const hoverTimer = useRef(0);
  if (onSettings) {
    return (
      <div className="relative min-w-0" style={style}>
        <TemplateGalleryCard template={template} onClick={onClick} selected={selected} disabled={disabled} label={label} />
        <button type="button" onClick={onSettings} disabled={disabled} aria-label={`${template.name} settings`} title="Settings for this template"
          className="absolute left-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white ring-1 ring-white/20 backdrop-blur hover:bg-black/85">
          <Settings2 size={14} />
        </button>
      </div>
    );
  }
  const kind = template.category ?? 'podcast';
  return (
    <button type="button" onClick={onClick}
      onMouseEnter={() => { hoverTimer.current = window.setTimeout(() => setHover(true), 250); }}
      onMouseLeave={() => { window.clearTimeout(hoverTimer.current); setHover(false); }} disabled={disabled} aria-label={label ?? `Use ${template.name}`} aria-pressed={selected}
      data-template-card={kind} title={template.blurb}
      className="group relative flex w-full min-w-0 flex-col gap-2 rounded-xl text-left focus-visible:outline-none disabled:cursor-wait disabled:opacity-50"
      style={style}>
      <div className={cn('relative aspect-[9/16] w-full overflow-hidden rounded-xl bg-panel-light ring-offset-2 ring-offset-surface transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-accent',
        selected ? 'ring-2 ring-accent' : 'group-hover:ring-1 group-hover:ring-border-light')}>
        <TemplateThumbnail template={template} />
        {hover && <TemplateHoverPreview template={template} />}
      </div>
      <p className={cn('truncate text-[13px] font-medium', selected ? 'text-text' : 'text-text-muted group-hover:text-text')}>{template.name}</p>
      {selected && <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[#16181d]" aria-hidden="true"><Check size={12} strokeWidth={3} /></span>}
    </button>
  );
}

// ─── Thumbnail: drawn by the real caption / title / frame renderer ───────

const THUMB_W = 216;
const THUMB_H = 384;
const thumbCache = new Map<string, string>();

function paintFootage(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  // Stylised "speaker" footage: soft studio gradient + a head-and-shoulders shape.
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#4a4560');
  g.addColorStop(1, '#221f30');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#5b5577';
  const cx = x + w / 2, s = Math.min(w, h);
  ctx.beginPath();
  ctx.arc(cx, y + h * 0.42, s * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx, y + h * 0.98, s * 0.36, s * 0.3, 0, Math.PI, 0);
  ctx.fill();
}

/** Draw the real frame (normalized source rect `src`) cover-fitted into a dest rect. */
function drawFrame(
  ctx: CanvasRenderingContext2D, sample: SampleFrame | null,
  dx: number, dy: number, dw: number, dh: number,
  src: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: 1, h: 1 },
  coverCrop?: (s: { x: number; y: number; w: number; h: number }, a: number, b: number) => { x: number; y: number; w: number; h: number },
) {
  if (!sample || !coverCrop) { paintFootage(ctx, dx, dy, dw, dh); return; }
  const c = coverCrop(src, sample.width / sample.height, dw / dh);
  ctx.drawImage(sample.image, c.x * sample.width, c.y * sample.height, c.w * sample.width, c.h * sample.height, dx, dy, dw, dh);
}

export async function renderThumb(template: PodcastTemplate, sample: SampleFrame | null, second: SampleFrame | null): Promise<string> {
  const [{ getPodcastStyleConfig }, overlays, sub, tit, scale, geo, frames, fonts] = await Promise.all([
    import('@/data/premadeTemplates'),
    import('@viral-clipper/shared/rendering/overlays'),
    import('@viral-clipper/shared/rendering/subtitleConfig'),
    import('@viral-clipper/shared/rendering/titleConfig'),
    import('@viral-clipper/shared/rendering/scale'),
    import('@viral-clipper/shared/rendering/geometry'),
    import('@viral-clipper/shared/rendering/frames'),
    import('@/services/fontLoader'),
  ]);
  const [hookMod] = await Promise.all([import('@viral-clipper/shared/rendering/hook')]);
  const s = getPodcastStyleConfig(template.id) ?? template.styles();
  // Keyed by the effective style, so a customized template re-renders.
  const key = `${template.id}:${sample?.key ?? 'none'}:${JSON.stringify(s)}`;
  const cached = thumbCache.get(key);
  if (cached) return cached;
  await fonts.ensureFontsLoaded([s.subtitle.font_name, s.subtitle.accent_font_name, ...emphasisFonts(s.subtitle), s.title.font_name, 'Inter']).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = THUMB_W;
  canvas.height = THUMB_H;
  const ctx = canvas.getContext('2d')!;
  const W = THUMB_W, H = THUMB_H;
  const title = SAMPLE_TITLE;
  const caption = SAMPLE_CAPTION;
  const frame = { style: s.export.frame ?? 'none', name: s.export.frame_name, handle: s.export.frame_handle,
    verified: s.export.frame_verified, bg: s.export.frame_bg } as const;
  const layout = template.layout;
  ctx.fillStyle = layout === 'boxed' ? frames.frameBackground(frame) : '#000';
  ctx.fillRect(0, 0, W, H);
  if (layout === 'boxed') {
    const box = geo.getBoxRect(W, H, { widthPct: s.export.box_width, heightPct: s.export.box_height,
      yPct: s.export.box_y, radius: (s.export.box_radius ?? 40) * H / 1080 });
    if (frame.style === 'blur') {
      ctx.save();
      ctx.filter = `blur(${Math.round(W * 0.035)}px) brightness(0.55)`;
      drawFrame(ctx, sample, -W * 0.08, -H * 0.08, W * 1.16, H * 1.16, undefined, geo.coverCrop);
      ctx.restore();
    }
    ctx.save();
    geo.roundRect(ctx, box.x, box.y, box.w, box.h, box.radius);
    ctx.clip();
    drawFrame(ctx, sample, box.x, box.y, box.w, box.h, undefined, geo.coverCrop);
    ctx.restore();
    if (frames.isPostFrame(frame.style)) {
      frames.drawPostMediaBorder(ctx, frame, box, W);
      frames.drawPostFrame(ctx, frame, title, box, W, H, null);
    }
  } else if (layout === 'split-2h') {
    drawFrame(ctx, sample, 0, 0, W, H / 2, second ? { x: 0.25, y: 0, w: 0.6, h: 1 } : { x: 0, y: 0, w: 0.5, h: 1 }, geo.coverCrop);
    drawFrame(ctx, second ?? sample, 0, H / 2, W, H / 2, second ? { x: 0.2, y: 0, w: 0.6, h: 1 } : { x: 0.5, y: 0, w: 0.5, h: 1 }, geo.coverCrop);
  } else if (s.export.hook_card) {
    // Hook card: the opening frame, with the video in its card.
    const { hookOptionsFrom } = await import('@/lib/hookOptions');
    const r = hookMod.hookRectAt(0, 4, W, H, hookOptionsFrom(s.export)!)!.rect;
    ctx.fillStyle = s.export.hook_bg ?? '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    geo.roundRect(ctx, r.x, r.y, r.w, r.h, r.radius);
    ctx.clip();
    drawFrame(ctx, sample, r.x, r.y, r.w, r.h, undefined, geo.coverCrop);
    ctx.restore();
  } else {
    drawFrame(ctx, sample, 0, 0, W, H, undefined, geo.coverCrop);
  }
  const titleOn = s.title.enabled !== false && !template.hideTitle && !frames.isPostFrame(frame.style);
  if (titleOn) {
    overlays.drawTitleOverlay(ctx, title,
      tit.titleStyleFromConfig(scale.scaleTitleConfig(s.title, W, H), W, H, autoTitleColors(title)), W, H);
  }
  if (s.subtitle.enabled !== false) {
    const st = sub.subtitleStyleFromConfig(scale.scaleSubtitleConfig(s.subtitle, W, H), W, H);
    if (s.export.hook_card && layout === 'standard') {
      const { hookOptionsFrom } = await import('@/lib/hookOptions');
      const ho = hookOptionsFrom(s.export)!;
      const r = hookMod.hookRectAt(0, 4, W, H, ho)!.rect;
      st.visualCenterY = hookMod.hookCaptionCenter(r, 0, 0, ho);
    }
    overlays.drawSubtitleOverlay(ctx, [{ start: '00:00:00', end: '00:00:03', text: caption }], 1.2, 0, st, W, H);
  }
  const url = canvas.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}

export function TemplateThumbnail({ template }: { template: PodcastTemplate }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Real podcast footage: social frames on the studio interview, the
      // rest on the JRE sample (split layouts stack host + guest).
      // Inside a project, show the look on the project's own footage.
      const own = await getProjectFrame();
      const main = own ?? await getSampleFrame(template.layout === 'boxed' ? 'studio' : 'rogan');
      const second = template.layout === 'split-2h' ? (own ?? await getSampleFrame('guest')) : null;
      const url = await renderThumb(template, main, second);
      if (!cancelled) setSrc(url);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [template]);
  return src
    ? <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
    : <div className="absolute inset-0 bg-panel-light" />;
}
