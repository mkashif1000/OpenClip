/**
 * What the brand kit does to clips as soon as they're found:
 *  - music: each clip gets the track the AI picked for it (when the kit lets
 *    the AI choose between several tracks);
 *  - translation: captions are translated into the kit's language, in the
 *    background (runs on this computer), and shown in that language.
 */

import type { ClipData } from '@/types';

const norm = (s: string) => s.toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Match each clip's AI-picked track name to the project's music. */
export async function withKitMusic(clips: ClipData[]): Promise<ClipData[]> {
  const { useProjectStore } = await import('@/stores/projectStore');
  const { useStyleStore } = await import('@/stores/styleStore');
  const tracks = useProjectStore.getState().currentProject?.music_tracks ?? [];
  if (tracks.length < 2 || useStyleStore.getState().styles.export.music_pick === 'one') return clips;
  return clips.map((c) => {
    if (!c.ai_music) return c;
    const want = norm(c.ai_music);
    const t = tracks.find((x) => norm(x.filename) === want) ?? tracks.find((x) => norm(x.filename).includes(want) || want.includes(norm(x.filename)));
    return t ? { ...c, edits: { ...(c.edits ?? {}), musicTrack: t.path } } : c;
  });
}

let running: Promise<void> | null = null;

/** Translate new clips' captions when the kit asks for it (English speech only, like the Translate panel). */
export function translateForKit(): void {
  if (running) return;
  running = (async () => {
    const { useStyleStore } = await import('@/stores/styleStore');
    const { useClipStore } = await import('@/stores/clipStore');
    const to = useStyleStore.getState().styles.export.auto_translate;
    if (!to || to === 'en') return;
    const clips = useClipStore.getState().clips.filter((c) => c.entries.length && !c.translations?.[to]);
    if (!clips.length) return;
    const { translateClips } = await import('@/services/translationService');
    const result = await translateClips({ clips, from: 'en', to });
    const { updateClip } = useClipStore.getState();
    for (const c of clips) {
      const lines = result[c.clip_id];
      if (lines) await updateClip(c.clip_id, { translations: { ...(c.translations ?? {}), [to]: lines } });
    }
    useStyleStore.getState().setExportSettings({ caption_language: to });
  })().catch((err) => console.warn('Automatic caption translation failed:', err)).finally(() => { running = null; });
}
