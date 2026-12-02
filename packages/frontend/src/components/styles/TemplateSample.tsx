import { useEffect, useRef } from 'react';
import { renderFrame } from '@/services/canvasRenderer';
import { ensureFontsLoaded } from '@/services/fontLoader';
import { getSampleFrame } from '@/services/sampleFrame';
import type { ClipData, LogoConfig, StyleConfig } from '@/types';
import type { PodcastTemplate } from '@/data/premadeTemplates';

export function TemplateSample({ styles, title, colors, layout, width, height, logoUrl, logoConfig }: {
  styles: StyleConfig; title: string; colors: number[]; layout: PodcastTemplate['layout']; width: number; height: number;
  logoUrl?: string; logoConfig?: LogoConfig | null;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let disposed = false;
    let fallbackBitmap: ImageBitmap | null = null;
    let source: ImageBitmap | null = null;
    let logoImg: HTMLImageElement | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    const clip: ClipData = { clip_id: 'sample', index: 1, title, start_time: 0, end_time: 4, duration: 4,
      score: 0, preview_text: '', status: 'pending', output_file: null, edits: { titleColors: colors },
      entries: [{ start: '00:00:00', end: '00:00:04', text: 'Make every word worth watching' }] };
    void (async () => {
      await ensureFontsLoaded([styles.subtitle.font_name, styles.title.font_name ?? 'Inter']);
      const realFrame = await getSampleFrame('studio');
      if (realFrame) {
        source = realFrame.image;
      } else {
        const background = new OffscreenCanvas(1280, 720);
        const ctx = background.getContext('2d')!;
        const gradient = ctx.createLinearGradient(0, 0, 1280, 720);
        gradient.addColorStop(0, '#1e2128'); gradient.addColorStop(0.5, '#282c35'); gradient.addColorStop(1, '#121419');
        ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1280, 720);
        fallbackBitmap = background.transferToImageBitmap();
        source = fallbackBitmap;
      }
      if (logoUrl) {
        try {
          const img = new Image();
          img.src = logoUrl;
          await img.decode();
          if (!disposed) logoImg = img;
        } catch { /* ignore broken logo */ }
      }
      if (disposed) return;
      const start = performance.now();
      const paint = () => {
        if (!disposed && source && ref.current) {
          renderFrame({
            video: source, canvas: ref.current, clip, styleConfig: styles,
            currentTimeSec: ((performance.now() - start) / 1000) % 4,
            clipStartSec: 0, width, height, layoutType: layout,
            logoImg, logoConfig: logoConfig ?? null,
          });
        }
      };
      paint(); timer = setInterval(paint, 100);
    })();
    return () => { disposed = true; if (timer) clearInterval(timer); fallbackBitmap?.close(); };
  }, [styles, title, colors, layout, width, height, logoUrl, logoConfig]);
  return <canvas ref={ref} width={width} height={height} aria-label="Sample template preview" className="w-full h-full" />;
}
