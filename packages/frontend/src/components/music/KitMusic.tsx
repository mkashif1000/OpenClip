/**
 * Music in a brand kit (Brand kit → Music & Sound) and in one clip (editor →
 * Audio). One switch turns the kit's music off; when it's on, it comes from a
 * playlist in your library or a built-in mood.
 */

import { useState } from 'react';
import { Music } from 'lucide-react';
import { NumberControl } from '@/components/styles/EditorControls';
import { FieldLabel, Pills, SettingGroup, Switch } from '@/components/ui/choice';
import { MusicDuckRow, useExport } from '@/components/brandkit/KitPanels';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { MUSIC_BEDS } from '@/data/musicBeds';
import { kitBeds, kitMusicTracks, kitPlaylist, musicLabel, musicSourceOf, MUSIC_VOLUME, useResolvedMusic, type MusicSource } from '@/lib/music';
import { createPlaylist, usePlaylists } from '@/services/playlists';
import { MoodTiles, PlayButton, PlaylistEditor, PlaylistTiles, useAudioPreview } from './Playlists';
import { LibraryMusicList } from './LibraryMusicList';
import { useLibrary } from '@/components/broll/BrollLibrary';
import type { ClipData, ClipEdits, MusicTrack } from '@/types';

const OWN = '__own';

/** The kit's music: on or off, from a playlist or a built-in mood, how loud, and lowered under speech. */
export function KitMusicPanel() {
  const [exp, set] = useExport();
  const project = useProjectStore((s) => s.currentProject);
  const draftMusic = useStyleStore((s) => s.draftMusic);
  const projectTracks: MusicTrack[] = project ? (project.music_tracks ?? []) : draftMusic;
  const playlists = usePlaylists();
  const source = musicSourceOf(exp, projectTracks);
  const on = source !== 'off';
  const playlist = kitPlaylist(exp, playlists);
  // Older projects and kits have tracks of their own instead of a playlist.
  const own = !exp.music_playlist && projectTracks.length ? { id: OWN, name: project ? 'This project’s tracks' : 'This kit’s tracks', count: projectTracks.length } : undefined;
  const tracks = kitMusicTracks(exp, projectTracks, playlists).filter((t) => t.selected);
  const volume = exp.music_bed_volume ?? MUSIC_VOLUME;

  const setSource = (v: Exclude<MusicSource, 'off'>) =>
    set(v === 'builtin' ? { music_source: 'builtin', music_bed: exp.music_bed ?? MUSIC_BEDS[0].id } : { music_source: 'playlist' });
  const beds = kitBeds(exp);
  const toggleBed = (id: string) => {
    const next = beds.includes(id) ? beds.filter((x) => x !== id) : [...beds, id];
    if (!next.length) return; // at least one mood stays picked; turn Music off for none
    set({ music_source: 'builtin', music_bed: next[0], music_beds: next.length > 1 ? next : undefined });
  };
  const setVolume = (v: number) => {
    set({ music_bed_volume: v / 100 });
    // Older track lists keep a volume per track: keep them in step.
    if (own) {
      const next = projectTracks.map((t) => ({ ...t, volume: v / 100 }));
      if (project) void useProjectStore.getState().updateCurrentProject({ music_tracks: next });
      else useStyleStore.getState().setDraftMusic(next);
    }
  };
  const saveOwnAsPlaylist = async () => {
    const p = await createPlaylist(project?.name ? `${project.name} music` : 'My playlist',
      projectTracks.map((t) => ({ fileId: t.path, name: t.filename })));
    set({ music_source: 'playlist', music_playlist: p.id });
  };

  return (
    <SettingGroup title="Music" hint={on ? 'Background music under every clip.' : 'No background music. A clip can still get a track of its own in the editor.'}
      control={<Switch label="Music" on={on} onChange={(v) => set({ music_off: v ? undefined : true })} />}>
      {on && <>
        <div><FieldLabel>Where it comes from</FieldLabel>
          <Pills label="Where the music comes from" value={source === 'builtin' ? 'builtin' : 'playlist'} onChange={setSource}
            options={[{ value: 'playlist', label: 'Your playlist' }, { value: 'builtin', label: 'Built-in' }]} /></div>

        {source === 'playlist' ? <>
          <PlaylistTiles label="Playlist for this kit" value={exp.music_playlist ?? (own ? OWN : null)} extra={own}
            onSelect={(id) => set(id === OWN ? { music_source: 'playlist', music_playlist: undefined } : { music_source: 'playlist', music_playlist: id })} />
          {playlist && <PlaylistEditor playlist={playlist} onDeleted={() => set({ music_playlist: undefined })} />}
          {exp.music_playlist && !playlist && playlists.length > 0 && <p className="text-xs text-text-dim">The playlist this kit used was deleted. Pick another one.</p>}
          {!exp.music_playlist && own && <OwnTracks tracks={projectTracks} onSave={() => void saveOwnAsPlaylist()} />}
          {!exp.music_playlist && !own && <p className="text-xs text-text-dim">Pick a playlist, or make one. Playlists live in your library, so every brand kit can use them.</p>}
          {tracks.length > 1 && (
            <div><FieldLabel>Each clip gets</FieldLabel>
              <Pills label="Which track each clip gets" value={exp.music_pick ?? 'ai'} onChange={(v) => set({ music_pick: v === 'ai' ? undefined : v })}
                options={[{ value: 'ai', label: 'The one that fits it best' }, { value: 'shuffle', label: 'Shuffled' }, { value: 'one', label: 'Always the first' }]} />
              <p className="mt-2 text-xs leading-5 text-text-dim">{exp.music_pick === 'one' ? 'Every clip plays the first track in the playlist.' : exp.music_pick === 'shuffle' ? `Each clip gets one of the ${tracks.length} tracks at random.` : `The clip finder picks one of the ${tracks.length} tracks to fit each clip's mood.`}</p></div>
          )}
        </> : <>
          <MoodTiles value={beds} onChange={toggleBed} />
          <p className="text-xs leading-5 text-text-dim">{beds.length > 1 ? `${beds.length} picked: each clip gets one of them at random.` : 'Pick more than one and each clip gets one of them at random.'}</p>
        </>}

        <NumberControl label="Music volume" value={Math.round(volume * 100)} min={2} max={60} unit="%" onChange={setVolume} />
        <MusicDuckRow />
      </>}
    </SettingGroup>
  );
}

function OwnTracks({ tracks, onSave }: { tracks: MusicTrack[]; onSave: () => void }) {
  const preview = useAudioPreview();
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-white/[0.06] rounded-lg ring-1 ring-white/[0.08]">
        {tracks.map((t) => (
          <li key={t.path} className="flex items-center gap-1 px-1.5 py-1">
            <PlayButton on={preview.playing === t.path} name={t.filename} onClick={() => void preview.toggle(t.path, { fileId: t.path })} />
            <span className="min-w-0 flex-1 truncate text-[13px] text-text" title={t.filename}>{t.filename}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onSave} className="text-xs font-medium text-text-muted underline underline-offset-2 hover:text-text">
        Save these as a playlist
      </button>
    </div>
  );
}

/** Editor → Audio: this clip's music is the kit's, none, or a track of its own. */
export function ClipMusicChoice({ clip, updateEdits, replacing, onReplaced }: {
  clip: ClipData;
  updateEdits: (patch: Partial<ClipEdits>) => Promise<void> | void;
  /** Opened from the timeline's music bar: show the tracks to choose from. */
  replacing?: boolean;
  onReplaced?: () => void;
}) {
  const exp = useStyleStore((s) => s.styles.export);
  const project = useProjectStore((s) => s.currentProject);
  const own = clip.edits?.musicTrack;
  const mode = own === 'none' ? 'none' : own ? 'own' : 'kit';
  const kitMusic = useResolvedMusic(exp, project?.music_tracks, undefined, clip.clip_id);
  const [choosing, setChoosing] = useState(false);
  const library = useLibrary();
  const music = (library ?? []).filter((x) => x.kind === 'audio' && x.role === 'music');
  const showList = mode === 'own' || choosing || replacing;
  const clipMusic = useResolvedMusic(exp, project?.music_tracks, own);
  const ownName = mode === 'own' ? musicLabel(clipMusic) : null;

  return (
    <div className="space-y-3" data-testid="clip-music-choice">
      <Pills label="Music in this clip" value={showList && mode !== 'own' ? 'own' : mode}
        onChange={(v) => {
          if (v === 'own') { setChoosing(true); return; }
          setChoosing(false);
          void updateEdits({ musicTrack: v === 'none' ? 'none' : undefined });
        }}
        options={[{ value: 'kit', label: 'Brand kit music' }, { value: 'none', label: 'No music' }, { value: 'own', label: 'A track of its own' }]} />
      <p className="flex items-center gap-1.5 text-xs text-text-dim">
        <Music className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {mode === 'none' ? 'This clip has no music.'
          : mode === 'own' ? `Playing ${ownName ?? 'your track'}.`
          : kitMusic.kind === 'none' ? 'The brand kit has no music on.' : `Plays ${musicLabel(kitMusic)}.`}
      </p>
      {showList && (music.length
        ? <LibraryMusicList items={music} inUse={new Set()} replacing current={own && own !== 'none' ? own : undefined}
            onUse={(m) => { void updateEdits({ musicTrack: m.fileId }); setChoosing(false); onReplaced?.(); }} />
        : <p className="text-xs text-text-dim">Your library has no music yet. Add some in Library, or to a playlist in Brand kit → Music &amp; Sound.</p>)}
    </div>
  );
}

