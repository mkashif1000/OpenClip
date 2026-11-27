import { useEffect, useRef, useState } from 'react';
import { useStyleStore } from '@/stores/styleStore';
import type { StudioHistory } from './useStudioHistory';
import { cn } from '@/lib/cn';
import { goTo } from '@/lib/navigate';
import { hookOptionsFrom } from '@/lib/hookOptions';
import { hookCaptionCenter, hookEndSec, hookRectAt } from '@viral-clipper/shared/rendering/hook';

/**
 * Move and resize text right on the preview (like CapCut): tap the title, the
 * captions or a text label to select it, drag it to move, drag the corner to
 * make it bigger or smaller. Sizes are in the template's units (px on a
 * 1080-tall frame) and positions in % of the frame, so preview and export agree.
 */
type Target = { kind: 'title' } | { kind: 'captions' } | { kind: 'label'; id: string };
type Box = { target: Target; label: string; cx: number; cy: number; w: number; h: number };

const REF_H = 1080;

export function TextHandles({ hasTitle, history, aspect, context = 'studio', clip, relTime = 0 }: { hasTitle: boolean; history?: StudioHistory; aspect: number; context?: 'studio' | 'edit';
  /** With the opening card on, captions sit under the card: the box follows them. */
  clip?: { entries?: Array<{ start: string; end: string; text: string }>; start_time: number } | null; relTime?: number }) {
  const styles = useStyleStore((s) => s.styles);
  const setTitle = useStyleStore((s) => s.setTitleStyle);
  const setSub = useStyleStore((s) => s.setSubtitleStyle);
  const setExp = useStyleStore((s) => s.setExportSettings);
  const ref = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const drag = useRef<{ key: string; mode: 'move' | 'size'; x: number; y: number; box: Box; start: unknown } | null>(null);
  const t = styles.title, s = styles.subtitle, e = styles.export;

  // Boxes in fractions of the frame (width 1 = frame width, height 1 = frame height).
  const boxes: Box[] = [];
  if (hasTitle && t.enabled !== false) {
    const fs = (t.font_size ?? 32) / REF_H;
    const lines = t.line2_color ? 2.4 : 1.6;
    boxes.push({ target: { kind: 'title' }, label: 'Title', cx: (t.position_x ?? 50) / 100, cy: (t.position_y ?? 20) / 100, w: (t.max_width ?? 86) / 100, h: fs * lines * 1.25 });
  }
  if (s.enabled !== false) {
    const fs = (s.font_size ?? 46) / REF_H;
    let cy = 1 - ((s.margin_v ?? 380) / REF_H) - fs * 0.35;
    const hookOpts = hookOptionsFrom(e);
    if (hookOpts && clip) {
      const H = 1000, W = H * aspect;
      const hk = hookRectAt(relTime, hookEndSec(clip.entries ?? [], clip.start_time, hookOpts), W, H, hookOpts);
      if (hk) cy = hookCaptionCenter(hk.rect, hk.p, cy * H) / H;
    }
    boxes.push({ target: { kind: 'captions' }, label: 'Captions', cx: (s.position_x ?? 50) / 100, cy, w: Math.min(0.9, (s.max_width ?? 80) / 100), h: fs * 1.6 });
  }
  for (const l of e.text_labels ?? []) {
    const fh = l.size / 1080 * Math.min(1, aspect) ; // labels scale with the frame's short side
    const w = Math.min(0.95, Math.max(0.12, l.text.length * fh * 0.55 / aspect));
    boxes.push({ target: { kind: 'label', id: l.id }, label: l.text || 'Text', cx: (l.x ?? 50) / 100, cy: l.y / 100, w, h: fh * 1.5 });
  }
  const keyOf = (b: Box) => (b.target.kind === 'label' ? `label:${b.target.id}` : b.target.kind);

  useEffect(() => {
    const move = (ev: PointerEvent) => {
      const d = drag.current, el = ref.current;
      if (!d || !el) return;
      const r = el.getBoundingClientRect();
      const dx = (ev.clientX - d.x) / r.width, dy = (ev.clientY - d.y) / r.height;
      const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
      const st = useStyleStore.getState().styles;
      if (d.mode === 'move') {
        const cx = clamp(d.box.cx + dx, 0.05, 0.95), cy = clamp(d.box.cy + dy, 0.03, 0.97);
        if (d.box.target.kind === 'title') setTitle({ position_x: Math.round(cx * 1000) / 10, position_y: Math.round(cy * 1000) / 10 });
        else if (d.box.target.kind === 'captions') {
          const fs = (st.subtitle.font_size ?? 46) / REF_H;
          setSub({ position_x: Math.round(cx * 1000) / 10, margin_v: Math.round(clamp((1 - cy - fs * 0.35) * REF_H, 0, REF_H)) });
        } else {
          const id = d.box.target.id;
          setExp({ text_labels: (st.export.text_labels ?? []).map((l) => (l.id === id ? { ...l, x: Math.round(cx * 1000) / 10, y: Math.round(cy * 1000) / 10 } : l)) });
        }
      } else {
        // Corner drag: the new height over the old one scales the text.
        const k = clamp((d.box.h + dy * 2) / d.box.h, 0.3, 4);
        const start = d.start as number;
        const size = Math.round(clamp(start * k, 8, 260));
        if (d.box.target.kind === 'title') setTitle({ font_size: size });
        else if (d.box.target.kind === 'captions') setSub({ font_size: size });
        else { const id = d.box.target.id; setExp({ text_labels: (st.export.text_labels ?? []).map((l) => (l.id === id ? { ...l, size } : l)) }); }
      }
    };
    const up = () => { drag.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [setTitle, setSub, setExp]);

  const begin = (ev: React.PointerEvent, b: Box, mode: 'move' | 'size') => {
    ev.stopPropagation();
    ev.preventDefault();
    const key = keyOf(b);
    setSel(key);
    history?.record(`drag:${key}:${mode}`);
    const st = useStyleStore.getState().styles;
    const start = b.target.kind === 'title' ? st.title.font_size ?? 32 : b.target.kind === 'captions' ? st.subtitle.font_size ?? 46
      : (st.export.text_labels ?? []).find((l) => b.target.kind === 'label' && l.id === b.target.id)?.size ?? 30;
    drag.current = { key, mode, x: ev.clientX, y: ev.clientY, box: b, start };
  };

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 z-20" onPointerDown={() => setSel(null)}>
      {boxes.map((b) => {
        const key = keyOf(b);
        const on = sel === key;
        return (
          <div key={key} role="button" tabIndex={0} aria-label={`Move ${b.label}`} title={on ? 'Drag to move · corner to resize' : `Tap to move or resize: ${b.label}`}
            onPointerDown={(ev) => begin(ev, b, 'move')}
            className={cn('pointer-events-auto absolute cursor-move rounded-md', on ? 'ring-2 ring-accent' : 'ring-1 ring-transparent hover:ring-white/50')}
            style={{ left: `${(b.cx - b.w / 2) * 100}%`, top: `${(b.cy - b.h / 2) * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, touchAction: 'none' }}>
            {on && <>
              <span className="pointer-events-none absolute -top-5 left-0 whitespace-nowrap rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-black">{b.label}</span>
              <button type="button" onPointerDown={(ev) => ev.stopPropagation()}
                onClick={() => goTo(b.target.kind === 'title' ? (context === 'edit' ? { tool: 'text' } : { tab: 'style', studio: 'title' })
                  : b.target.kind === 'captions' ? { tab: 'style', studio: 'captions' } : { tab: 'style', studio: 'brand' })}
                className="absolute -top-5 right-0 whitespace-nowrap rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-black shadow">Edit style</button>
              <span role="button" aria-label={`Resize ${b.label}`} onPointerDown={(ev) => begin(ev, b, 'size')}
                className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-black bg-accent" style={{ touchAction: 'none' }} />
            </>}
          </div>
        );
      })}
    </div>
  );
}
