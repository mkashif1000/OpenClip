/**
 * Frames: decoration around the boxed video, drawn by ONE implementation for
 * both the live preview (Remotion CanvasOverlay) and the export (canvas).
 *
 *  - 'post-light' / 'post-dark': a social-post card — avatar, name, verified
 *    badge, @handle and the clip title as the post text, video below.
 *  - 'blur': the boxed video over a blurred, zoomed copy of itself.
 *  - 'color': a solid background color.
 */

import { fontStack } from './fonts';
import { roundRect } from './geometry';

export type FrameStyle = 'none' | 'post-light' | 'post-dark' | 'blur' | 'color';

export interface FrameOptions {
  style: FrameStyle;
  /** Display name shown on post cards. */
  name?: string;
  /** Handle without "@". */
  handle?: string;
  /** Background color for 'color' (and fallback for others). */
  bg?: string;
  /** Show the verified badge on post cards. */
  verified?: boolean;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const POST_THEMES = {
  'post-light': { bg: '#ffffff', text: '#0f1419', muted: '#536471', badge: '#1d9bf0', avatar: '#cfd9de' },
  'post-dark': { bg: '#000000', text: '#e7e9ea', muted: '#71767b', badge: '#1d9bf0', avatar: '#333639' },
} as const;

export function isPostFrame(style?: FrameStyle | null): style is 'post-light' | 'post-dark' {
  return style === 'post-light' || style === 'post-dark';
}

/** Solid background color behind the boxed video. */
export function frameBackground(opts: FrameOptions | null | undefined): string {
  if (!opts || opts.style === 'none' || opts.style === 'blur') return '#000000';
  if (isPostFrame(opts.style)) return POST_THEMES[opts.style].bg;
  return opts.bg || '#000000';
}

function wrapText(ctx: Ctx, text: string, maxWidth: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || !line) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Post-card chrome above the video box. `box` is the video rect in output px.
 * Everything scales with the frame width so 720p and 1080p look identical.
 */
export function drawPostFrame(
  ctx: Ctx,
  opts: FrameOptions,
  text: string,
  box: { x: number; y: number; w: number; h: number },
  width: number,
  _height: number,
  avatar?: CanvasImageSource | null,
): void {
  if (!isPostFrame(opts.style)) return;
  const theme = POST_THEMES[opts.style];
  const u = width / 1080; // design unit: 1 px at 1080 wide
  const left = box.x;
  const right = box.x + box.w;
  const avatarSize = Math.round(112 * u);
  const nameSize = Math.round(44 * u);
  const handleSize = Math.round(38 * u);
  const textSize = Math.round(50 * u);
  const textLineH = Math.round(textSize * 1.28);
  const gap = Math.round(30 * u);

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Post text (wrapped) sits directly above the video.
  ctx.font = `500 ${textSize}px ${fontStack('Inter')}`;
  const lines = wrapText(ctx, text || '', box.w).slice(0, 5);
  const textBlockH = lines.length * textLineH;
  const textTop = box.y - gap - textBlockH;
  ctx.fillStyle = theme.text;
  lines.forEach((ln, i) => ctx.fillText(ln, left, textTop + (i + 1) * textLineH - Math.round(textLineH * 0.24)));

  // Header row: avatar, name + badge, handle.
  const headerTop = textTop - gap - avatarSize;
  const cx = left + avatarSize / 2, cy = headerTop + avatarSize / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, avatarSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (avatar) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(left, headerTop, avatarSize, avatarSize);
    ctx.drawImage(avatar, left, headerTop, avatarSize, avatarSize);
  } else {
    ctx.fillStyle = theme.avatar;
    ctx.fillRect(left, headerTop, avatarSize, avatarSize);
    const initial = (opts.name || 'O').trim().charAt(0).toUpperCase();
    ctx.fillStyle = theme.text;
    ctx.font = `700 ${Math.round(avatarSize * 0.45)}px ${fontStack('Inter')}`;
    ctx.textAlign = 'center';
    ctx.fillText(initial, cx, cy + avatarSize * 0.16);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  const textX = left + avatarSize + Math.round(26 * u);
  const name = opts.name?.trim() || 'Your Name';
  const handle = `@${(opts.handle?.trim() || 'yourhandle').replace(/^@/, '')}`;
  ctx.font = `700 ${nameSize}px ${fontStack('Inter')}`;
  ctx.fillStyle = theme.text;
  const nameY = headerTop + avatarSize * 0.46;
  const maxNameW = right - textX - nameSize * 1.4;
  let shownName = name;
  while (ctx.measureText(shownName).width > maxNameW && shownName.length > 2) shownName = shownName.slice(0, -2) + '…';
  ctx.fillText(shownName, textX, nameY);

  if (opts.verified !== false) {
    const bx = textX + ctx.measureText(shownName).width + nameSize * 0.55;
    const by = nameY - nameSize * 0.36;
    const r = nameSize * 0.42;
    ctx.fillStyle = theme.badge;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, r * 0.28);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - r * 0.45, by + r * 0.02);
    ctx.lineTo(bx - r * 0.1, by + r * 0.38);
    ctx.lineTo(bx + r * 0.5, by - r * 0.32);
    ctx.stroke();
  }

  ctx.font = `400 ${handleSize}px ${fontStack('Inter')}`;
  ctx.fillStyle = theme.muted;
  ctx.fillText(handle, textX, headerTop + avatarSize * 0.92);
  ctx.restore();
}

/** Thin rounded border around the post's video, like an embedded media card. */
export function drawPostMediaBorder(
  ctx: Ctx, opts: FrameOptions, box: { x: number; y: number; w: number; h: number; radius: number }, width: number,
): void {
  if (!isPostFrame(opts.style)) return;
  ctx.save();
  ctx.strokeStyle = opts.style === 'post-light' ? '#cfd9de' : '#2f3336';
  ctx.lineWidth = Math.max(1, Math.round(2 * width / 1080));
  roundRect(ctx, box.x, box.y, box.w, box.h, box.radius);
  ctx.stroke();
  ctx.restore();
}
