/**
 * Export clips as an editing project for Premiere Pro, DaVinci Resolve and
 * Final Cut (via the widely supported FCP7 "xmeml" format). Each clip becomes
 * a sequence that cuts the ORIGINAL recording (no re-encode), with the
 * transcript cuts from the Edit tab applied, plus an .srt caption file per
 * clip timed to that sequence.
 *
 * The browser never learns the source file's folder, so the editor will ask
 * to relink "<filename>" on first open — point it at the original video.
 */

import type { ClipData, Project } from '@/types';
import { timeToSeconds, secondsToSrtTime } from '@viral-clipper/shared/utils';
import { censorText } from '@viral-clipper/shared/rendering/captionExtras';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Source ranges to keep: the clip minus transcript cuts. */
export function keptRanges(clip: ClipData): Array<{ start: number; end: number }> {
  const cuts = [...(clip.edits?.cutRanges ?? [])]
    .map((c) => ({ start: Math.max(clip.start_time, c.start), end: Math.min(clip.end_time, c.end) }))
    .filter((c) => c.end > c.start)
    .sort((a, b) => a.start - b.start);
  const out: Array<{ start: number; end: number }> = [];
  let t = clip.start_time;
  for (const c of cuts) {
    if (c.start > t + 0.02) out.push({ start: t, end: c.start });
    t = Math.max(t, c.end);
  }
  if (clip.end_time > t + 0.02) out.push({ start: t, end: clip.end_time });
  return out;
}

/** Map a source time onto the cut sequence (null if it falls in a cut). */
function seqTime(src: number, ranges: Array<{ start: number; end: number }>): number | null {
  let acc = 0;
  for (const r of ranges) {
    if (src < r.start) return acc;
    if (src <= r.end) return acc + (src - r.start);
    acc += r.end - r.start;
  }
  return null;
}

function rateXml(fps: number): string {
  const ntsc = Math.abs(fps - Math.round(fps)) > 0.01;
  return `<rate><timebase>${Math.round(fps)}</timebase><ntsc>${ntsc ? 'TRUE' : 'FALSE'}</ntsc></rate>`;
}

export function buildXmeml(opts: {
  project: Project;
  clips: ClipData[];
  outputWidth: number;
  outputHeight: number;
}): string {
  const { project, clips, outputWidth, outputHeight } = opts;
  const v = project.video_file!;
  // Frame numbers use the REAL rate (29.97, 23.976…) so cuts don't drift on
  // long recordings; the XML timebase is the rounded rate with the NTSC flag.
  const fps = v.fps && v.fps > 1 ? v.fps : 30;
  const rate = rateXml(fps);
  const srcFrames = Math.round((v.duration ?? clips.reduce((m, c) => Math.max(m, c.end_time), 0)) * fps);
  const fileName = esc(v.filename);
  const fileFull = `<file id="file-1"><name>${fileName}</name><pathurl>file://localhost/${encodeURIComponent(v.filename)}</pathurl>${rate}<duration>${srcFrames}</duration>`
    + `<media><video><samplecharacteristics><width>${v.width ?? 1920}</width><height>${v.height ?? 1080}</height></samplecharacteristics></video>`
    + `<audio><samplecharacteristics><samplerate>48000</samplerate><depth>16</depth></samplecharacteristics><channelcount>2</channelcount></audio></media></file>`;
  let fileWritten = false;
  const fileRef = () => { if (fileWritten) return '<file id="file-1"/>'; fileWritten = true; return fileFull; };

  const sequences = clips.map((clip, ci) => {
    const ranges = keptRanges(clip);
    let pos = 0;
    const vItems: string[] = [];
    const aItems: string[] = [];
    ranges.forEach((r, ri) => {
      const inF = Math.round(r.start * fps);
      const outF = Math.round(r.end * fps);
      const len = outF - inF;
      if (len <= 0) return;
      const common = `<name>${fileName}</name><duration>${srcFrames}</duration>${rate}<start>${pos}</start><end>${pos + len}</end><in>${inF}</in><out>${outF}</out>`;
      vItems.push(`<clipitem id="v${ci + 1}-${ri + 1}">${common}${fileRef()}</clipitem>`);
      aItems.push(`<clipitem id="a${ci + 1}-${ri + 1}">${common}<file id="file-1"/><sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack></clipitem>`);
      pos += len;
    });
    const name = esc(`${String(clip.index).padStart(2, '0')} ${clip.edits?.customTitle || clip.title || 'Clip'}`.slice(0, 80));
    return `<sequence id="seq-${ci + 1}"><name>${name}</name><duration>${pos}</duration>${rate}`
      + `<media><video><format><samplecharacteristics>${rate}<width>${outputWidth}</width><height>${outputHeight}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>`
      + `<track>${vItems.join('')}</track></video><audio><track>${aItems.join('')}</track></audio></media></sequence>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5"><project><name>${esc(project.name)} clips</name><children>${sequences.join('')}</children></project></xmeml>\n`;
}

/** Captions for one clip, retimed to its cut sequence. */
export function buildClipSrt(clip: ClipData, lines?: string[]): string {
  const ranges = keptRanges(clip);
  const out: string[] = [];
  clip.entries.forEach((e, i) => {
    const a = seqTime(timeToSeconds(e.start), ranges);
    const b = seqTime(timeToSeconds(e.end), ranges);
    if (a == null || b == null || b <= a) return;
    out.push(`${out.length + 1}\n${secondsToSrtTime(a)} --> ${secondsToSrtTime(b)}\n${(lines?.[i] || e.text).trim()}\n`);
  });
  return out.join('\n');
}

/** Zip: one XML project + one SRT per clip. */
export async function buildNleBundle(project: Project, clips: ClipData[], outputWidth: number, outputHeight: number, language?: string, censor = false): Promise<Blob> {
  const { createZip } = await import('./zip');
  const enc = new TextEncoder();
  const files = [{ name: 'OpenClip clips.xml', data: enc.encode(buildXmeml({ project, clips, outputWidth, outputHeight })) }];
  for (const clip of clips) {
    const lines = language && language !== 'original' ? clip.translations?.[language] : undefined;
    const name = `${String(clip.index).padStart(2, '0')} ${(clip.title || 'clip').replace(/[^\w -]+/g, '').slice(0, 50)}.srt`;
    const text = buildClipSrt(clip, lines);
    files.push({ name, data: enc.encode(censor ? censorText(text) : text) });
  }
  files.push({ name: 'README.txt', data: enc.encode(
    `Open "OpenClip clips.xml" in Premiere Pro (File > Import), DaVinci Resolve (File > Import > Timeline) or Final Cut via an XML converter.\n`
    + `Each clip is a sequence cut from your original video "${project.video_file?.filename}". When asked, relink it to that file.\n`
    + `Captions for each clip are in the matching .srt file. Silence removal, B-roll, captions styles and layouts are not included; render the MP4 in OpenClip for those.\n`) });
  return createZip(files);
}
