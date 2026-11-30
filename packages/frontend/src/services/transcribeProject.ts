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
