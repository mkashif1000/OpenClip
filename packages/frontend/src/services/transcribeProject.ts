/**
 * Transcribe one project's video and save the results (SRT + word timeline)
 * to that project. Shared by the Import tab and the multi-video queue, so a
 * project doesn't have to be the open one to be transcribed.
 */

import type { Project } from '@/types';

export type TranscribeEngine = 'local' | 'assemblyai';

export async function transcribeProject(project: Project, opts: {
  engine: TranscribeEngine;
  language?: string;
  assemblyaiKey?: string;
  signal?: AbortSignal;
  onProgress?: (p: { pct: number; detail?: string }) => void;
}): Promise<Partial<Project>> {
  if (!project.video_file?.path || !project.video_file.duration) throw new Error('This project has no video yet.');
  // The part of the video to clip (whole video when not set).
  const full = project.video_file.duration;
  const r = project.clip_range;
  const start = r ? Math.max(0, Math.min(full - 1, r.start)) : 0;
  const end = r ? Math.max(start + 1, Math.min(full, r.end)) : full;
  const args = { videoOpfsId: project.video_file.path, durationSec: end - start, startSec: start, onProgress: opts.onProgress, language: opts.language ?? 'auto', signal: opts.signal };

  let result: { srtText: string; words: Array<{ t0: number; t1: number; text: string }> };
  try {
    if (opts.engine === 'assemblyai') {
      if (!opts.assemblyaiKey) throw new Error('Add an AssemblyAI key in Settings, or use on-device transcription.');
      const { transcribeWithAssemblyAI } = await import('./assemblyTranscribe');
      result = await transcribeWithAssemblyAI({ ...args, apiKey: opts.assemblyaiKey });
    } else {
      const { transcribeVideo } = await import('./whisperService');
      result = await transcribeVideo(args);
    }
  } catch (err) {
    // A video with no sound track: say so plainly instead of ffmpeg's log line.
    const { isNoAudioError, NO_AUDIO_MESSAGE } = await import('./ffmpegService');
    if (isNoAudioError(err)) throw new Error(NO_AUDIO_MESSAGE);
    throw err;
  }
  const srtText = result.srtText;
  const words = result.words;
  if (!words.length) throw new Error('No speech detected in the video');

  const label = opts.engine === 'assemblyai' ? 'AI Transcript (AssemblyAI).srt' : 'AI Transcript (Whisper).srt';
  const enc = new TextEncoder();
  const { opfsWriteBytes } = await import('./opfs');
  const { dbRegisterFile, dbUpdateProject } = await import('./db');
  const pid = project.project_id;
  const srtId = `${pid}_srt_whisper`;
  const wordsId = `${pid}_words`;
  const srtBytes = enc.encode(srtText);
  const wordBytes = enc.encode(JSON.stringify(words));
  await opfsWriteBytes(srtId, srtBytes);
  await opfsWriteBytes(wordsId, wordBytes);
  (await import('./wordTimeline')).clearWordTimelineCache();
  await dbRegisterFile({ file_id: srtId, filename: label, file_type: 'srt', size_bytes: srtBytes.length, opfs_id: srtId, project_id: pid });
  await dbRegisterFile({ file_id: wordsId, filename: 'whisper-words.json', file_type: 'words', size_bytes: wordBytes.length, opfs_id: wordsId, project_id: pid });
  const updates: Partial<Project> = {
    srt_file: { file_id: srtId, filename: label, file_type: 'srt', size_bytes: srtBytes.length, path: srtId },
    whisper_words: wordsId,
  };
  await dbUpdateProject(pid, updates);
  return updates;
}

/**
 * Use a video's own subtitles (from YouTube etc., via OpenClip Helper) as the project's transcript, so
 * transcription is skipped. There are no word times: features that need them spread each line over its words.
 */
type Cue = { start: number; end: number; text: string };

/** Keep the video's own subtitles with the project (not used yet: setup offers them instead of transcribing). */
export async function keepVideoSubtitles(projectId: string, cues: Cue[], info: { lang: string; automatic: boolean }): Promise<Partial<Project>> {
  const lines = cues.filter((c) => c.text.trim());
  if (!lines.length) return {};
  const bytes = new TextEncoder().encode(JSON.stringify(lines));
  const { opfsWriteBytes } = await import('./opfs');
  const { dbRegisterFile, dbUpdateProject } = await import('./db');
  const id = `${projectId}_video_subs`;
  await opfsWriteBytes(id, bytes);
  await dbRegisterFile({ file_id: id, filename: `Video subtitles (${info.lang}).json`, file_type: 'words', size_bytes: bytes.length, opfs_id: id, project_id: projectId });
  const updates: Partial<Project> = { video_subs: { file_id: id, lang: info.lang, automatic: info.automatic, lines: lines.length } };
  await dbUpdateProject(projectId, updates);
  return updates;
}

/** Make the kept subtitles the transcript. */
export async function applyVideoSubtitles(projectId: string, kept: NonNullable<Project['video_subs']>): Promise<Partial<Project>> {
  const { opfsReadBytes } = await import('./opfs');
  const cues = JSON.parse(new TextDecoder().decode(await opfsReadBytes(kept.file_id))) as Cue[];
  return attachSubtitleTranscript(projectId, cues, kept);
}

export async function attachSubtitleTranscript(projectId: string, cues: Array<{ start: number; end: number; text: string }>, info: { lang: string; automatic: boolean }): Promise<Partial<Project>> {
  const two = (n: number, w = 2) => String(n).padStart(w, '0');
  const time = (sec: number) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    return `${two(Math.floor(ms / 3600000))}:${two(Math.floor((ms % 3600000) / 60000))}:${two(Math.floor((ms % 60000) / 1000))},${two(ms % 1000, 3)}`;
  };
  const srtText = cues.filter((c) => c.text.trim()).map((c, k) => `${k + 1}\n${time(c.start)} --> ${time(c.end)}\n${c.text.trim()}\n`).join('\n');
  if (!srtText) throw new Error('The subtitles were empty.');
  const label = `Video subtitles (${info.lang}${info.automatic ? ', automatic' : ''}).srt`;
  const bytes = new TextEncoder().encode(srtText);
  const { opfsWriteBytes } = await import('./opfs');
  const { dbRegisterFile, dbUpdateProject } = await import('./db');
  const srtId = `${projectId}_srt_whisper`;
  await opfsWriteBytes(srtId, bytes);
  (await import('./wordTimeline')).clearWordTimelineCache();
  await dbRegisterFile({ file_id: srtId, filename: label, file_type: 'srt', size_bytes: bytes.length, opfs_id: srtId, project_id: projectId });
  // No word file: an older one would otherwise win over these subtitles.
  const updates: Partial<Project> = { srt_file: { file_id: srtId, filename: label, file_type: 'srt', size_bytes: bytes.length, path: srtId }, whisper_words: null };
  await dbUpdateProject(projectId, updates);
  return updates;
}
