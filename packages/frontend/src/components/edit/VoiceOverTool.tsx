import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Play, Square } from 'lucide-react';
import type { ClipData, ClipEdits } from '@/types';
import { VOICES } from '@/services/ttsService';
import { voiceModel } from '@/services/modelManager';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';

const VOICE_KEY = 'openclip_voiceover_voice';

/**
 * Heavy, optional: type a line, a local voice speaks it, and it plays at the
 * playhead in the export (mixed over the original audio).
 */
export function VoiceOverTool({ clip, getPlayhead, updateEdits }: {
  clip: ClipData; getPlayhead: () => number; updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>;
}) {
  const items = clip.edits?.voiceovers ?? [];
  const [voiceId, setVoiceId] = useState(() => localStorage.getItem(VOICE_KEY) ?? VOICES[0].id);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const voice = VOICES.find((v) => v.id === voiceId) ?? VOICES[0];
  const model = useMemo(() => voiceModel(voice.id, voice.name, voice.sizeMB), [voice]);
  const { ready } = useModelStatus(model);

  useEffect(() => () => { audioRef.current?.pause(); }, []);

  const save = (next: typeof items) => void updateEdits({ voiceovers: next.length ? next : undefined });

  const generate = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const [{ speak }, { encodeWav }, { opfsWriteBytes }] = await Promise.all([
        import('@/services/ttsService'), import('@/lib/voiceTrack'), import('@/services/opfs'),
      ]);
      const { samples, sampleRate } = await speak(text.trim(), voice.id);
      const { useProjectStore } = await import('@/stores/projectStore');
      const pid = useProjectStore.getState().currentProject?.project_id ?? 'local';
      // Named and registered under the project, so Storage can show it and deleting the project frees it.
      const fileId = `${pid}_vo_${clip.clip_id}_${Date.now()}`;
      const wav = await encodeWav(samples, sampleRate).arrayBuffer();
      await opfsWriteBytes(fileId, wav);
      try {
        const { dbRegisterFile } = await import('@/services/db');
        await dbRegisterFile({ file_id: fileId, filename: `${text.trim().slice(0, 40)}.wav`, file_type: 'music', size_bytes: wav.byteLength, opfs_id: fileId, project_id: pid });
      } catch { /* registry is best-effort */ }
      const at = Math.min(Math.max(getPlayhead(), clip.start_time), clip.end_time - 0.3);
      save([...items, { id: Math.random().toString(36).slice(2, 9), text: text.trim(), voiceId: voice.id, at, fileId, duration: samples.length / sampleRate }]);
      setText('');
    } catch (err) {
      setError((err as Error)?.message || 'The voice couldn’t speak that line.');
    } finally {
      setBusy(false);
    }
  };

  const listen = async (id: string, fileId: string) => {
    audioRef.current?.pause();
    if (playing === id) { setPlaying(null); return; }
    const { opfsGetBlobUrl } = await import('@/services/opfs');
    const a = new Audio(await opfsGetBlobUrl(fileId));
    audioRef.current = a;
    a.onended = () => { setPlaying(null); URL.revokeObjectURL(a.src); };
    setPlaying(id);
    void a.play();
  };

  const remove = async (id: string, fileId: string) => {
    save(items.filter((x) => x.id !== id));
    try { await (await import('@/services/opfs')).opfsDeleteFile(fileId); } catch { /* already gone */ }
  };

  return (
    <div className="mt-5 space-y-3 border-t border-white/8 pt-5">
      <p className="text-xs font-semibold text-text-dim">Voice-over (optional, heavy)</p>
      <p className="flex gap-2 text-xs leading-5 text-text-muted">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
        <span>A synthetic voice made on this computer: each voice is a {voice.sizeMB} MB download, a line takes a few seconds.
          It plays over the original audio in the export, so put it in a pause or over B-roll.</span>
      </p>
      <select aria-label="Voice" value={voice.id}
        onChange={(e) => { setVoiceId(e.target.value); localStorage.setItem(VOICE_KEY, e.target.value); }}
        className="w-full rounded-lg border border-white/10 bg-panel-light px-2.5 py-1.5 text-[13px] text-text">
        {VOICES.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.sizeMB} MB</option>)}
      </select>
      {ready === false && <ModelPrompt model={model} compact />}
      <textarea aria-label="Voice-over text" value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={400}
        placeholder="What should the voice say?"
        className="w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-sm text-text focus:border-accent focus:outline-none" />
      <button type="button" onClick={() => void generate()} disabled={busy || ready !== true || !text.trim()}
        className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
        {busy ? 'Speaking…' : 'Add at playhead'}
      </button>
      {error && <p role="alert" className="text-xs text-error">{error}</p>}
      {items.map((v) => (
        <div key={v.id} className="flex items-center gap-2 rounded-lg bg-white/[0.035] p-2 text-xs">
          <button type="button" aria-label={playing === v.id ? 'Stop' : 'Listen'} onClick={() => void listen(v.id, v.fileId)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/8 text-text hover:bg-white/15">
            {playing === v.id ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          </button>
          <span className="min-w-0 flex-1 truncate text-text" title={v.text}>{v.text}</span>
          <span className="tabular text-text-dim">{(v.at - clip.start_time).toFixed(1)}s</span>
          <button type="button" aria-label="Remove voice-over" onClick={() => void remove(v.id, v.fileId)} className="px-1.5 text-text-dim hover:text-error">×</button>
        </div>
      ))}
    </div>
  );
}
