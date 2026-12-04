/**
 * What goes into a download besides the videos: a thumbnail per clip, and
 * caption text files (one per clip, and/or one for the whole batch), all
 * made in the browser. The choices live in the export settings, so a brand
 * kit can remember them.
 */

import { timeToSeconds } from '@viral-clipper/shared/utils';
import type { ClipData, ExportSettings } from '@/types';
import { getClipFilename } from '@/services/renderService';

const NL = '\r\n'; // Windows Notepad shows plain \n on one line in old versions; \r\n reads everywhere.
const RULE = '─'.repeat(48);

const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const titleOf = (c: ClipData, k: number) => (c.edits?.customTitle || c.title || `Clip ${k + 1}`).trim();
const baseName = (c: ClipData) => getClipFilename(c, c.index).replace(/\.mp4$/i, '');

/** The words people hear, as readable lines: "[0:12] text". Long gaps start a new paragraph. */
function spokenLines(c: ClipData): string[] {
  const out: string[] = [];
  let last = -Infinity;
  for (const e of c.entries ?? []) {
    const text = e.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const t = timeToSeconds(e.start) - c.start_time;
    if (out.length && t - last > 2.5) out.push('');
    out.push(`[${mmss(t)}] ${text}`);
    last = timeToSeconds(e.end) - c.start_time;
  }
  return out;
}

/** One clip's file: what to post (ready to paste), then what is said. */
export function clipCaptionText(c: ClipData, k: number): string {
  const lines: string[] = [];
  lines.push(titleOf(c, k).toUpperCase(), RULE);
  lines.push(`Video:   ${getClipFilename(c, c.index)}`);
  lines.push(`Length:  ${mmss(c.duration)}`);
  if (c.score) lines.push(`Score:   ${c.score} / 100`);
  lines.push('');
  lines.push('POST CAPTION (copy and paste)', RULE);
  const post = [c.description?.trim(), (c.hashtags ?? []).join(' ').trim()].filter(Boolean).join(NL + NL);
  lines.push(post || '(No post caption was written for this clip.)');
  if (c.comment_questions?.length) lines.push('', `Pinned comment idea: ${c.comment_questions[0]}`);
  lines.push('');
  lines.push('WHAT IS SAID', RULE);
  const spoken = spokenLines(c);
  lines.push(...(spoken.length ? spoken : ['(No captions.)']));
  lines.push('');
  return lines.join(NL);
}

/** Every clip in one file, numbered, with a list of contents first. */
export function batchCaptionText(clips: ClipData[], projectName?: string): string {
  const head: string[] = [];
  head.push(`${(projectName || 'OpenClip export').trim()}`, `${clips.length} clip${clips.length === 1 ? '' : 's'} · made ${new Date().toLocaleString()}`, '');
  head.push('CONTENTS', RULE);
  clips.forEach((c, k) => head.push(`${String(k + 1).padStart(2, ' ')}. ${titleOf(c, k)}  (${mmss(c.duration)})`));
  head.push('', '');
  const body = clips.map((c, k) => `${'═'.repeat(48)}${NL}CLIP ${k + 1} OF ${clips.length}${NL}${'═'.repeat(48)}${NL}${clipCaptionText(c, k)}`);
  return head.join(NL) + body.join(NL + NL);
}

export interface BundleChoices { thumbnails: boolean; captionsEach: boolean; captionsBatch: boolean }
export const bundleChoices = (exp?: Partial<ExportSettings> | null): BundleChoices => ({
  thumbnails: !!exp?.thumbnail_auto,
  captionsEach: !!exp?.caption_files?.each,
  captionsBatch: !!exp?.caption_files?.batch,
});
export const bundlesExtras = (b: BundleChoices) => b.thumbnails || b.captionsEach || b.captionsBatch;

const utf8 = (s: string) => new TextEncoder().encode('﻿' + s); // BOM: Notepad and Excel read the accents right.

/**
 * The extra files for a set of clips, with folder names when several clips
 * go in one zip (thumbnails/, captions/). Thumbnails that fail are skipped.
 */
export async function extraEntries(clips: ClipData[], opts: {
  choices: BundleChoices; exp?: Partial<ExportSettings> | null; videoId?: string; projectName?: string;
  folders: boolean; onStep?: (label: string) => void;
}): Promise<Array<{ name: string; data: Uint8Array }>> {
  const { choices, folders } = opts;
  const out: Array<{ name: string; data: Uint8Array }> = [];
  if (choices.thumbnails && opts.videoId) {
    const { renderThumbnail, activeThumbStyle } = await import('@/services/thumbnailStyle');
    const style = activeThumbStyle(opts.exp);
    for (let i = 0; i < clips.length; i++) {
      opts.onStep?.(`Thumbnail ${i + 1} of ${clips.length}…`);
      try {
        const jpg = await renderThumbnail(opts.videoId, clips[i], style);
        out.push({ name: `${folders ? 'thumbnails/' : ''}${baseName(clips[i])}_thumbnail.jpg`, data: new Uint8Array(await jpg.arrayBuffer()) });
      } catch (err) { console.warn('Thumbnail skipped:', err); }
    }
  }
  if (choices.captionsEach) {
    clips.forEach((c, k) => out.push({ name: `${folders ? 'captions/' : ''}${baseName(c)}_captions.txt`, data: utf8(clipCaptionText(c, k)) }));
  }
  if (choices.captionsBatch && (clips.length > 1 || !choices.captionsEach)) {
    out.push({ name: 'all_captions.txt', data: utf8(batchCaptionText(clips, opts.projectName)) });
  }
  return out;
}
