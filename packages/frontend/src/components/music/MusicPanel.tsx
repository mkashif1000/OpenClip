import { useState, useRef, useEffect } from 'react';
import { Play, Pause, Volume2, X, Upload, ChevronUp, ChevronDown } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { opfsGetBlobUrl, opfsDeleteFile } from '@/services/opfs';
import { dbDeleteFileEntry } from '@/services/db';
import type { MusicTrack } from '@/types';
import { LibraryMusicList } from './LibraryMusicList';

interface MusicPanelProps {
  onTrackSelect?: (track: MusicTrack | null) => void;
  /** Replace mode: picking a track swaps this clip's music (keeping its volume). */
  replaceFor?: { clipTrack?: string; onPick: (path: string) => void };
}

export function MusicPanel({ onTrackSelect, replaceFor }: MusicPanelProps) {
  const project = useProjectStore((s) => s.currentProject);
  const updateCurrentProject = useProjectStore((s) => s.updateCurrentProject);
  const draftMusic = useStyleStore((s) => s.draftMusic);
  const setDraftMusic = useStyleStore((s) => s.setDraftMusic);
  const musicPick = useStyleStore((s) => s.styles.export.music_pick);

  const tracks = project ? (project.music_tracks ?? []) : draftMusic;
  const [playingPath, setPlayingPath] = useState<string | null>(null);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [libMusic, setLibMusic] = useState<import('@/services/brollLibrary').LibraryItem[]>([]);
  useEffect(() => {
    let off = () => {};
    void import('@/services/brollLibrary').then((lib) => {
      const load = () => { void lib.libraryAudio('music').then(setLibMusic); };
      load();
      off = lib.onLibraryChange(load);
    });
    return () => off();
  }, []);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<Record<string, string>>({});

  blobUrlsRef.current = blobUrls;

  // Revoke all track object URLs and stop playback when unmounting.
  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
      for (const url of Object.values(blobUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      blobUrlsRef.current = {};
    };
  }, []);

  // Stop audio when switching projects and notify parent of active track.
  useEffect(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingPath(null);
  }, [project?.project_id]);

  useEffect(() => {
    const firstSelected = tracks.find((t: MusicTrack) => t.selected);
    onTrackSelect?.(firstSelected ?? null);
  }, [tracks]); // eslint-disable-line react-hooks/exhaustive-deps

  // Resolve blob URLs for tracks stored in OPFS and revoke removed track URLs.
  useEffect(() => {
    let cancelled = false;
    const activePaths = new Set(tracks.map((t) => t.path));

    setBlobUrls((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [p, url] of Object.entries(prev)) {
        if (activePaths.has(p)) {
          next[p] = url;
        } else {
          URL.revokeObjectURL(url);
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    const resolve = async () => {
      const newUrls: Record<string, string> = {};
      for (const track of tracks) {
        if (track.path && !blobUrlsRef.current[track.path]) {
          try {
            const url = await opfsGetBlobUrl(track.path);
            if (cancelled) {
              URL.revokeObjectURL(url);
              return;
            }
            newUrls[track.path] = url;
          } catch {
            // file may not be in OPFS yet (e.g., old data)
          }
        }
      }
      if (!cancelled && Object.keys(newUrls).length > 0) {
        setBlobUrls((prev) => {
          const merged = { ...prev };
          for (const [p, url] of Object.entries(newUrls)) {
            if (merged[p] && merged[p] !== url) URL.revokeObjectURL(url);
            else merged[p] = url;
          }
          return merged;
        });
      }
    };
    void resolve();

    return () => {
      cancelled = true;
    };
  }, [tracks]);

  const saveAndNotify = async (updated: MusicTrack[]) => {
    if (project) await updateCurrentProject({ music_tracks: updated });
    else setDraftMusic(updated);
    const firstSelected = updated.find((t) => t.selected);
    onTrackSelect?.(firstSelected || null);
  };

  const handleFilePicker = async () => {
    if ('showOpenFilePicker' in window && !navigator.webdriver) {
      // Modern File System Access API (Chrome/Edge)
      try {
        const handles = await (window as any).showOpenFilePicker({
          multiple: true,
          types: [{ description: 'Audio files', accept: { 'audio/*': ['.mp3', '.aac', '.m4a', '.wav', '.ogg', '.flac'] } }],
        });
        await importFiles(await Promise.all(handles.map((h: any) => h.getFile())));
      } catch (err: any) {
        if (err?.name !== 'AbortError') console.error('File picker error:', err);
      }
    } else {
      // Firefox fallback: native file input
      fileInputRef.current?.click();
    }
  };

  const handleInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) await importFiles(files);
    e.target.value = '';
  };

  const importFiles = async (files: File[]) => {
    setImporting(true);
    const newTracks: MusicTrack[] = [...tracks];

    // Music goes into your library (one copy for every project) and the
    // project/brand kit points at it.
    const { addToLibrary, loadLibrary } = await import('@/services/brollLibrary');
    for (const file of files) {
      if (newTracks.some((t) => t.filename === file.name)) continue;
      let item = (await loadLibrary()).find((x) => x.kind === 'audio' && x.name === file.name && x.size === file.size);
      if (!item) [item] = await addToLibrary([file], { role: 'music' });
      if (!item) continue;
      newTracks.push({ path: item.fileId, filename: file.name, volume: 0.1, selected: true });
    }

    await saveAndNotify(newTracks);
    setImporting(false);
  };

  const toggleSelect = (idx: number) => {
    const updated = tracks.map((t, i) => i === idx ? { ...t, selected: !t.selected } : t);
    saveAndNotify(updated);
  };

  const setVolume = (idx: number, vol: number) => {
    const clamped = Math.max(0, Math.min(100, vol));
    const updated = tracks.map((t, i) => i === idx ? { ...t, volume: clamped / 100 } : t);
    saveAndNotify(updated);
  };

  const removeTrack = async (idx: number) => {
    const removed = tracks[idx];
    if (removed && playingPath === removed.path) stopAudio();
    const updated = tracks.filter((_, i) => i !== idx);
    await saveAndNotify(updated);
    // Library music stays in the library; only older per-project copies are deleted.
    if (removed?.path && !removed.path.startsWith('lib_')) {
      await opfsDeleteFile(removed.path).catch(() => {});
      await dbDeleteFileEntry(removed.path).catch(() => {});
    }
  };

  const playAudio = (track: MusicTrack) => {
    stopAudio();
    const url = blobUrls[track.path];
    if (!url) return;
    const audio = new Audio(url);
    audio.volume = Math.max(track.volume, 0.05);
    audio.play().catch(console.error);
    audio.onended = () => setPlayingPath(null);
    audioRef.current = audio;
    setPlayingPath(track.path);
  };

  const stopAudio = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingPath(null);
  };

  const selectedCount = tracks.filter((t) => t.selected).length;
  // The clip's music now: its own pick, else the project's first switched-on track.
  const currentPath = replaceFor?.clipTrack && replaceFor.clipTrack !== 'none' ? replaceFor.clipTrack : tracks.find((t) => t.selected)?.path;

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-text flex items-center gap-2">
        <Volume2 className="w-4 h-4" />
        Background Music
      </h3>

      {/* Hidden file input fallback for Firefox */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.aac,.m4a,.wav,.ogg,.flac"
        onChange={handleInputChange}
        className="hidden"
      />

      <button
        type="button"
        onClick={handleFilePicker}
        disabled={importing}
        className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-white/20 glass-subtle text-text hover:bg-white/5 hover:border-white/40 text-sm font-medium transition-all w-full justify-center disabled:opacity-50"
      >
        <Upload className="w-4 h-4" />
        {importing ? 'Importing…' : tracks.length > 0 ? 'Add More Tracks' : 'Import Music Files'}
      </button>

      <p className="text-xs text-text-dim">
        Added music is kept in your library for every project. Supports .mp3, .aac, .wav, .ogg
      </p>
      <LibraryMusicList
        items={libMusic}
        inUse={new Set(tracks.map((t) => t.path))}
        current={replaceFor ? currentPath : undefined}
        replacing={!!replaceFor}
        onUse={(m) => {
          if (replaceFor) {
            // Swap: the new track joins the project (not switched on for other clips) with the old one's volume.
            const old = tracks.find((t) => t.path === currentPath);
            if (!tracks.some((t) => t.path === m.fileId)) void saveAndNotify([...tracks, { path: m.fileId, filename: m.name, volume: old?.volume ?? 0.1, selected: false }]);
            else if (old) void saveAndNotify(tracks.map((t) => (t.path === m.fileId ? { ...t, volume: old.volume } : t)));
            replaceFor.onPick(m.fileId);
            return;
          }
          void saveAndNotify([...tracks, { path: m.fileId, filename: m.name, volume: 0.1, selected: true }]);
        }}
      />

      {tracks.length > 0 && <p className="text-xs text-text-muted">{project ? 'In this project' : 'In this brand kit'}</p>}
      {tracks.length > 0 && (
        <div className="space-y-1 max-h-64 overflow-y-auto">
          {tracks.map((track, idx) => (
            <div
              key={track.path}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-all ${
                track.selected ? 'bg-white/10 border-white/20 shadow-soft' : 'glass-subtle border-white/5'
              }`}
            >
              <input
                type="checkbox"
                checked={track.selected}
                onChange={() => toggleSelect(idx)}
                className="switch shrink-0 scale-90"
              />
              <span className="text-xs font-medium text-text truncate flex-1" title={track.filename}>
                {track.filename}
              </span>

              {track.selected && (() => {
                const vol = Math.round(track.volume * 100);
                return (
                  <div className="flex items-center gap-2 shrink-0 bg-[#111]/50 px-2 py-1.5 rounded-lg border border-white/5">
                    <Volume2 className="w-3.5 h-3.5 text-text-dim" />
                    <div className="flex items-center justify-between bg-black/30 border border-white/10 rounded-lg p-1 w-16 shadow-inner">
                      <input
                        type="number" min={0} max={100}
                        value={vol}
                        onChange={(e) => setVolume(idx, Number(e.target.value))}
                        className="w-full bg-transparent text-text text-xs font-mono text-center focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <div className="flex flex-col border-l border-white/10 pl-1">
                        <button 
                          onClick={() => setVolume(idx, Math.min(100, vol + 1))} 
                          className="hover:bg-white/10 rounded px-0.5 text-text-dim hover:text-white transition-colors"
                        >
                          <ChevronUp className="w-2.5 h-2.5" />
                        </button>
                        <button 
                          onClick={() => setVolume(idx, Math.max(0, vol - 1))} 
                          className="hover:bg-white/10 rounded px-0.5 text-text-dim hover:text-white transition-colors"
                        >
                          <ChevronDown className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                    <span className="text-xs text-text-dim font-mono">%</span>
                  </div>
                );
              })()}

              <div className="flex items-center gap-1 shrink-0 ml-1">
                <button
                  onClick={() => playingPath === track.path ? stopAudio() : playAudio(track)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-text-muted hover:text-text transition-colors"
                >
                  {playingPath === track.path ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={() => removeTrack(idx)}
                  className="p-1.5 rounded-lg hover:bg-error/20 text-text-dim hover:text-error transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedCount > 1 && (
        <p className="text-xs text-text-dim">
          {selectedCount} tracks active — {musicPick === 'one' ? 'first track used for every clip.' : 'the AI picks the best track for each clip.'}
        </p>
      )}
    </div>
  );
}
