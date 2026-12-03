import { useEffect, useRef, useState } from 'react';
import { useStyleStore } from '@/stores/styleStore';
import type { StudioHistory } from './useStudioHistory';
import { cn } from '@/lib/cn';
import { goTo } from '@/lib/navigate';
import { drawnBox } from '@viral-clipper/shared/rendering/drawnBounds';
import { hookOptionsFrom } from '@/lib/hookOptions';
import { hookCaptionCenter, hookEndSec, hookRectAt } from '@viral-clipper/shared/rendering/hook';
import type { TextOverlayItem } from '@viral-clipper/shared/rendering/cards';
import type { LowerThirdItem } from '@viral-clipper/shared/rendering/lowerThirds';
import { DEFAULT_CAM_BOX, layoutSegmentAt } from '@viral-clipper/shared/rendering/geometry';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
import { clipTexts, textsPatch } from '@/lib/clipExtras';
import type { CardImage, ClipEdits } from '@/types';
import { cardImage } from '@/lib/cardImages';

/**
 * Grab, move and resize every element right on the preview (title, captions,
 * logo, texts, brand labels, lower thirds, and floating camera boxes).
 * Sizes and positions use the renderer's exact units so preview and export agree.
 */
type Target =
  | { kind: 'title' }
  | { kind: 'captions' }
  | { kind: 'text'; id: string }
  | { kind: 'logo' }
  | { kind: 'label'; id: string }
  | { kind: 'lowerThird'; id: string }
  | { kind: 'camBox' }
  | { kind: 'card'; which: 'intro' | 'outro' };
type Box = { target: Target; label: string; cx: number; cy: number; w: number; h: number };

const REF_H = 1080;

export function TextHandles({ hasTitle, titleOn, history, aspect, context = 'studio', clip, relTime = 0, logo = null, showCamBox, durationSec }: {
  hasTitle: boolean;
  /** This clip shows its title even though the template has titles off. */
  titleOn?: boolean;
  history?: StudioHistory;
  aspect: number;
  context?: 'studio' | 'edit';
  /** With the opening card on, captions sit under the card: the box follows them. */
  clip?: { clip_id?: string; entries?: Array<{ start: string; end: string; text: string }>; start_time: number; end_time?: number; edits?: ClipEdits } | null;
  relTime?: number;
  /** The logo (centre %, width % of the frame, height/width of the image): drag and resize it too. */
  logo?: { x: number; y: number; size: number; ratio: number } | null;
  /** Force showing the floating camera box handle (e.g. when previewing Gameplay/Screen Share). */
  showCamBox?: boolean;
  /** Length of what is playing, so the outro image's handle shows over the end card. */
  durationSec?: number;
}) {
  const styles = useStyleStore((s) => s.styles);
  const setTitle = useStyleStore((s) => s.setTitleStyle);
  const setSub = useStyleStore((s) => s.setSubtitleStyle);
  const setExp = useStyleStore((s) => s.setExportSettings);
  const ref = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const drag = useRef<{ key: string; mode: 'move' | 'size'; x: number; y: number; box: Box; start: unknown; pos: { x: number; y: number } } | null>(null);
  const [guides, setGuides] = useState({ v: false, h: false });
  const t = styles.title, s = styles.subtitle, e = styles.export;

  // Deselect when clicking outside any handle (the wrapper itself is pointer-events-none).
  useEffect(() => {
    if (!sel) return;
    const onDown = (ev: PointerEvent) => {
      const root = ref.current;
      if (!root) return;
      if (!root.contains(ev.target as Node)) setSel(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [sel]);

  // Where the preview actually drew the title and captions (exact), read from its canvases.
  const [, bump] = useState(0);
  const measured = (kind: 'title' | 'captions') => {
    const host = ref.current?.parentElement;
    if (!host) return null;
    for (const c of host.querySelectorAll('canvas')) { const b = drawnBox(c, kind); if (b && b.w > 0 && b.h > 0) return b; }
    return null;
  };
  // Re-read after each paint (drawing happens after this renders) and while fonts load.
  const lastKey = useRef('');
  useEffect(() => {
    const check = () => {
      const k = JSON.stringify([measured('title'), measured('captions')]);
      if (k !== lastKey.current) { lastKey.current = k; bump((n) => n + 1); }
    };
    const raf = requestAnimationFrame(() => requestAnimationFrame(check));
    const iv = window.setInterval(check, 400);
    return () => { cancelAnimationFrame(raf); window.clearInterval(iv); };
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const pad = 0.01;
  const exact = (b: { x: number; y: number; w: number; h: number }) => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w + pad * 2, h: b.h + pad * 2 });

  // Boxes in fractions of the frame (width 1 = frame width, height 1 = frame height).
  const boxes: Box[] = [];
  if (hasTitle && (t.enabled !== false || titleOn)) {
    const fs = (t.font_size ?? 32) / REF_H;
    const lines = t.line2_color ? 2.4 : 1.6;
    const m = measured('title');
    boxes.push(m ? { target: { kind: 'title' }, label: 'Title', ...exact(m) }
      : { target: { kind: 'title' }, label: 'Title', cx: (t.position_x ?? 50) / 100, cy: (t.position_y ?? 20) / 100, w: (t.max_width ?? 86) / 100, h: fs * lines * 1.25 });
  }
  if (s.enabled !== false) {
    const fs = (s.font_size ?? 46) / REF_H;
    let cy = 1 - ((s.margin_v ?? 380) / REF_H) - fs * 0.35;
    const hookOpts = hookOptionsFrom(e);
    if (hookOpts && clip) {
      const H = 1000, W = H * aspect;
      const hk = hookRectAt(relTime, hookEndSec(clip.entries ?? [], clip.start_time, hookOpts), W, H, hookOpts);
      if (hk) cy = hookCaptionCenter(hk.rect, hk.p, cy * H, hookOpts) / H;
    }
    const m = measured('captions');
    boxes.push(m ? { target: { kind: 'captions' }, label: 'Captions', ...exact(m) }
      : { target: { kind: 'captions' }, label: 'Captions', cx: (s.position_x ?? 50) / 100, cy, w: Math.min(0.9, (s.max_width ?? 80) / 100), h: fs * 1.6 });
  }
  for (const l of e.text_labels ?? []) {
    if (!l.text?.trim()) continue;
    if ((l.start != null && relTime < l.start) || (l.end != null && relTime > l.end)) continue;
    const fh = (l.size / 1080) * Math.min(1, aspect); // labels scale with the frame's short side
    const w = Math.min(0.95, Math.max(0.12, l.text.length * fh * 0.55 / aspect));
    boxes.push({ target: { kind: 'label', id: l.id }, label: l.text || 'Text', cx: (l.x ?? 50) / 100, cy: l.y / 100, w, h: fh * 1.5 });
  }
  // Texts on this clip that show right now (Edit): drag to move, corner to resize.
  const texts = context === 'edit' && clip ? clipTexts({ start_time: clip.start_time, end_time: clip.end_time ?? clip.start_time + 1e6, edits: clip.edits }) : [];
  const srcNow = (clip?.start_time ?? 0) + relTime;
  for (const o of texts) {
    if (!o.text.trim() || srcNow < o.start - 0.05 || srcNow > o.end + 0.05) continue;
    const k = o.scale ?? 1;
    const longest = Math.max(...o.text.split('\n').map((l) => l.length), 4);
    const big = o.look === 'big';
    const w = Math.min(0.96, Math.max(0.18, longest * 0.034 * k / Math.min(1, aspect / 0.5625)));
    const lines = Math.min(4, Math.ceil((longest * 0.034 * k) / 0.84));
    boxes.push({ target: { kind: 'text', id: o.id }, label: 'Text', cx: (o.x ?? 50) / 100, cy: o.y / 100,
      w, h: Math.min(0.5, (big ? 0.11 : 0.055) * k * Math.max(1, lines)) });
  }
  // Lower thirds (name tags & places) showing right now: drag anywhere and resize.
  if (context === 'edit' && clip?.edits?.lowerThirds?.length) {
    for (const lt of clip.edits.lowerThirds) {
      if (!lt.name.trim() || srcNow < lt.start - 0.05 || srcNow > lt.end + 0.05) continue;
      const k = lt.scale ?? 1;
      const w = lt.preset === 'news' ? 0.96 : Math.min(0.9, Math.max(0.28, (Math.max(lt.name.length, lt.sub?.length ?? 0) * 0.032 + 0.1) * k));
      const h = Math.min(0.32, (lt.sub ? 0.11 : 0.075) * k);
      const cx = lt.x != null ? lt.x / 100 : lt.align === 'center' || lt.preset === 'news' ? 0.5 : Math.min(0.95 - w / 2, 0.07 + w / 2);
      boxes.push({ target: { kind: 'lowerThird', id: lt.id }, label: lt.name, cx, cy: (lt.y ?? 72) / 100, w, h });
    }
  }
  // Floating camera box (Gameplay / Screen share): drag to move anywhere, corner to resize.
  const segNow = clip?.edits?.layoutSegments?.length ? layoutSegmentAt(clip.edits.layoutSegments, srcNow) : null;
  const activeLayout = segNow?.layout ?? clip?.edits?.layout;
  const hasFloatCam = showCamBox
    || (activeLayout === 'gameplay' && e.gameplay_cam === 'float')
    || ((activeLayout === 'screen' || activeLayout === 'pip') && e.screen_cam === 'float');
  if (hasFloatCam) {
    const cam = e.cam_box ?? DEFAULT_CAM_BOX;
    const w = Math.max(0.15, Math.min(0.9, cam.w / 100));
    const h = Math.min(0.7, (w * aspect) / (4 / 3));
    boxes.push({ target: { kind: 'camBox' }, label: 'Camera box', cx: cam.x / 100, cy: cam.y / 100, w, h });
  }
  // The logo: drag to move anywhere, corner to resize.
  if (logo) {
    const w = logo.size / 100;
    boxes.push({ target: { kind: 'logo' }, label: 'Logo', cx: logo.x / 100, cy: logo.y / 100, w, h: w * aspect * logo.ratio });
  }

  // Image intro/outro cards: move and resize the picture while paused on the card.
  const clipLen = durationSec ?? (clip && clip.end_time != null ? clip.end_time - clip.start_time : null);
  for (const which of ['intro', 'outro'] as const) {
    const isOn = which === 'intro' ? e.intro_card && e.intro_kind === 'image' : e.outro_card && e.outro_kind === 'image';
    const img = which === 'intro' ? e.intro_image : e.outro_image;
    if (!isOn || !img?.src) continue;
    const sec = which === 'intro' ? e.intro_seconds ?? 1.6 : e.outro_seconds ?? 2;
    const showing = which === 'intro' ? relTime < sec : clipLen != null && relTime > clipLen - sec;
    if (!showing) continue;
    const bmp = cardImage(img.src);
    const w = img.w / 100;
    boxes.push({ target: { kind: 'card', which }, label: which === 'intro' ? 'Intro image' : 'Outro image', cx: img.x / 100, cy: img.y / 100, w, h: w * aspect * (bmp ? bmp.height / bmp.width : 1) });
  }

  const keyOf = (b: Box) => (
    b.target.kind === 'label' ? `label:${b.target.id}`
    : b.target.kind === 'text' ? `text:${b.target.id}`
    : b.target.kind === 'lowerThird' ? `lt:${b.target.id}`
    : b.target.kind === 'card' ? `card:${b.target.which}`
    : b.target.kind
  );
  const liveClip = () => (clip?.clip_id ? useClipStore.getState().clips.find((x) => x.clip_id === clip.clip_id) ?? null : null);
  const setText = (id: string, patch: Partial<TextOverlayItem>) => {
    const c = liveClip();
    if (!c) return;
    const items = clipTexts(c).map((o) => (o.id === id ? { ...o, ...patch } : o));
    void useClipStore.getState().updateClipEdits(c.clip_id, textsPatch(items));
  };
  const setLowerThird = (id: string, patch: Partial<LowerThirdItem>) => {
    const c = liveClip();
    if (!c) return;
    const items = (c.edits?.lowerThirds ?? []).map((o) => (o.id === id ? { ...o, ...patch } : o));
    void useClipStore.getState().updateClipEdits(c.clip_id, { lowerThirds: items });
  };
  const setCard = (which: 'intro' | 'outro', patch: Partial<CardImage>) => {
    const ex = useStyleStore.getState().styles.export;
    const cur = which === 'intro' ? ex.intro_image : ex.outro_image;
    if (!cur) return;
    setExp(which === 'intro' ? { intro_image: { ...cur, ...patch } } : { outro_image: { ...cur, ...patch } });
  };
  const setLogo = (patch: { x?: number; y?: number; size?: number }) => {
    const p = useProjectStore.getState().currentProject;
    if (p?.logo_config) {
      void useProjectStore.getState().updateCurrentProject({ logo_config: { ...p.logo_config, ...patch } });
      return;
    }
    const draft = useStyleStore.getState().draftLogo;
    if (draft) useStyleStore.getState().setDraftLogo({ ...draft, ...patch });
  };

  useEffect(() => {
    const move = (ev: PointerEvent) => {
      const d = drag.current, el = ref.current;
      if (!d || !el) return;
      const r = el.getBoundingClientRect();
      const dx = (ev.clientX - d.x) / r.width, dy = (ev.clientY - d.y) / r.height;
      const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
      const st = useStyleStore.getState().styles;
      if (d.mode === 'move') {
        // Snap the item's centre to the frame's centre lines (like CapCut) and show a guide.
        let mx = dx, my = dy;
        const snapX = Math.abs(d.box.cx + dx - 0.5) < 0.015, snapY = Math.abs(d.box.cy + dy - 0.5) < 0.012;
        if (snapX) mx = 0.5 - d.box.cx;
        if (snapY) my = 0.5 - d.box.cy;
        setGuides((g) => (g.v === snapX && g.h === snapY ? g : { v: snapX, h: snapY }));
        const p = d.pos;
        const px = Math.round(clamp(p.x + mx * 100, 3, 97) * 10) / 10;
        const py = Math.round(clamp(p.y + my * 100, 2, 98) * 10) / 10;
        if (d.box.target.kind === 'title') setTitle({ position_x: px, position_y: py });
        else if (d.box.target.kind === 'text') setText(d.box.target.id, { x: px, y: clamp(py, 3, 97) });
        else if (d.box.target.kind === 'lowerThird') setLowerThird(d.box.target.id, { x: px, y: clamp(py, 5, 95) });
        else if (d.box.target.kind === 'logo') setLogo({ x: px, y: py });
        else if (d.box.target.kind === 'card') setCard(d.box.target.which, { x: px, y: py });
        else if (d.box.target.kind === 'camBox') {
          const cur = st.export.cam_box ?? DEFAULT_CAM_BOX;
          setExp({ cam_box: { ...cur, x: Math.round(clamp(p.x + mx * 100, 8, 92)), y: Math.round(clamp(p.y + my * 100, 6, 94)) } });
        } else if (d.box.target.kind === 'captions') {
          // Always position captions from bottom margin cleanly (forces bottom anchor if moved).
          setSub({ position: 'bottom', position_x: px, margin_v: Math.round(clamp(p.y - my * REF_H, 0, REF_H)) });
        } else {
          const id = d.box.target.id;
          setExp({ text_labels: (st.export.text_labels ?? []).map((l) => (l.id === id ? { ...l, x: px, y: py } : l)) });
        }
      } else {
        // Corner drag: texts, logos, lower thirds and camera boxes grow with width (steadier than short height).
        const wide = d.box.target.kind === 'text' || d.box.target.kind === 'logo' || d.box.target.kind === 'lowerThird' || d.box.target.kind === 'camBox' || d.box.target.kind === 'card';
        const k = clamp(wide ? (d.box.w + dx * 2) / d.box.w : (d.box.h + dy * 2) / d.box.h, 0.3, 4);
        const start = d.start as number;
        const size = Math.round(clamp(start * k, 8, 260));
        if (d.box.target.kind === 'title') setTitle({ font_size: size });
        else if (d.box.target.kind === 'text') setText(d.box.target.id, { scale: Math.round(clamp(start * k, 30, 300)) / 100 });
        else if (d.box.target.kind === 'lowerThird') setLowerThird(d.box.target.id, { scale: Math.round(clamp(start * k, 40, 250)) / 100 });
        else if (d.box.target.kind === 'logo') setLogo({ size: Math.round(clamp(start * k, 3, 90) * 10) / 10 });
        else if (d.box.target.kind === 'card') setCard(d.box.target.which, { w: Math.round(clamp(start * k, 10, 100)) });
        else if (d.box.target.kind === 'camBox') {
          const cur = st.export.cam_box ?? DEFAULT_CAM_BOX;
          setExp({ cam_box: { ...cur, w: Math.round(clamp(start * k, 18, 80)) } });
        } else if (d.box.target.kind === 'captions') setSub({ font_size: size });
        else { const id = d.box.target.id; setExp({ text_labels: (st.export.text_labels ?? []).map((l) => (l.id === id ? { ...l, size } : l)) }); }
      }
    };
    const up = () => { drag.current = null; setGuides({ v: false, h: false }); };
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
    const c = liveClip();
    const curText = b.target.kind === 'text' && c ? clipTexts(c).find((o) => b.target.kind === 'text' && o.id === b.target.id) : undefined;
    const curLt = b.target.kind === 'lowerThird' && c ? (c.edits?.lowerThirds ?? []).find((o) => b.target.kind === 'lowerThird' && o.id === b.target.id) : undefined;
    const curLogo = useProjectStore.getState().currentProject?.logo_config ?? useStyleStore.getState().draftLogo;
    const curCam = st.export.cam_box ?? DEFAULT_CAM_BOX;
    const curCard = b.target.kind === 'card' ? (b.target.which === 'intro' ? st.export.intro_image : st.export.outro_image) : undefined;
    const start = b.target.kind === 'card' ? curCard?.w ?? 60
      : b.target.kind === 'title' ? st.title.font_size ?? 32
      : b.target.kind === 'text' ? Math.round((curText?.scale ?? 1) * 100)
      : b.target.kind === 'lowerThird' ? Math.round((curLt?.scale ?? 1) * 100)
      : b.target.kind === 'logo' ? curLogo?.size ?? 15
      : b.target.kind === 'camBox' ? curCam.w
      : b.target.kind === 'captions' ? st.subtitle.font_size ?? 46
      : (st.export.text_labels ?? []).find((l) => b.target.kind === 'label' && l.id === b.target.id)?.size ?? 30;
    // Where the item is now, in its own units: moves are added to this.
    const lbl = b.target.kind === 'label' ? (st.export.text_labels ?? []).find((l) => b.target.kind === 'label' && l.id === b.target.id) : null;
    // If captions were anchored at top/center, convert their current visual center into margin_v before dragging.
    const capBaseY = st.subtitle.position === 'bottom' || !st.subtitle.position
      ? (st.subtitle.margin_v ?? 380)
      : Math.round((1 - b.cy) * REF_H);
    const pos = b.target.kind === 'card' ? { x: curCard?.x ?? 50, y: curCard?.y ?? 50 }
      : b.target.kind === 'title' ? { x: st.title.position_x ?? 50, y: st.title.position_y ?? 20 }
      : b.target.kind === 'text' ? { x: curText?.x ?? 50, y: curText?.y ?? 50 }
      : b.target.kind === 'lowerThird' ? { x: curLt?.x ?? Math.round(b.cx * 100), y: curLt?.y ?? 72 }
      : b.target.kind === 'logo' ? { x: curLogo?.x ?? 50, y: curLogo?.y ?? 85 }
      : b.target.kind === 'camBox' ? { x: curCam.x, y: curCam.y }
      : b.target.kind === 'captions' ? { x: st.subtitle.position_x ?? 50, y: capBaseY }
      : { x: lbl?.x ?? 50, y: lbl?.y ?? 50 };
    drag.current = { key, mode, x: ev.clientX, y: ev.clientY, box: b, start, pos };
  };

  const editAction = (b: Box) => {
    if (b.target.kind === 'card') return { tab: 'style' as const, studio: 'intro' };
    if (context === 'edit') {
      if (b.target.kind === 'logo' || b.target.kind === 'label') return { tool: 'brand' };
      if (b.target.kind === 'captions') return { tool: 'captions' };
      if (b.target.kind === 'camBox') return { tool: 'layout' };
      return { tool: 'text' };
    }
    if (b.target.kind === 'title') return { tab: 'style' as const, studio: 'title' };
    if (b.target.kind === 'captions') return { tab: 'style' as const, studio: 'captions' };
    if (b.target.kind === 'camBox') return { tab: 'style' as const, studio: 'sizes' };
    return { tab: 'style' as const, studio: 'brand' };
  };

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 z-20">
      {guides.v && <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-fuchsia-400 shadow-[0_0_6px_rgba(232,121,249,0.9)]" />}
      {guides.h && <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-fuchsia-400 shadow-[0_0_6px_rgba(232,121,249,0.9)]" />}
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
                onClick={() => goTo(editAction(b))}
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
