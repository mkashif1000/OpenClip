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
  const { musicChoices } = await import('@/lib/music');
  const { loadPlaylists } = await import('@/services/playlists');
  const tracks = musicChoices(useStyleStore.getState().styles.export, useProjectStore.getState().currentProject?.music_tracks ?? [], await loadPlaylists());
  if (tracks.length < 2) return clips;
  return clips.map((c) => {
    if (!c.ai_music) return c;
    const want = norm(c.ai_music);
    const t = tracks.find((x) => norm(x.filename) === want) ?? tracks.find((x) => norm(x.filename).includes(want) || want.includes(norm(x.filename)));
    return t ? { ...c, edits: { ...(c.edits ?? {}), musicTrack: t.path } } : c;
  });
}

/**
 * Auto Hook: when the brand kit has auto_hook enabled, check each clip that
 * didn't already get an AI-picked cold-open hook and attach a strong hook
 * moment from inside the clip if its opening is weak.
 */
export async function withAutoHook(clips: ClipData[]): Promise<ClipData[]> {
  const { useStyleStore } = await import('@/stores/styleStore');
  if (!useStyleStore.getState().styles.export.auto_hook) return clips;
  const { detectAutoHook } = await import('@/lib/clipSegments');
  return clips.map((c) => {
    if (c.edits?.hookDisabled || c.edits?.hookSegment) return c;
    const detected = detectAutoHook(c);
    return detected ? { ...c, edits: { ...(c.edits ?? {}), hookSegment: detected } } : c;
  });
}

/** New clips start in the layout picked before they existed (Fit, or a brand kit's layout). */
export async function withStartLayout(clips: ClipData[]): Promise<ClipData[]> {
  const { useStyleStore } = await import('@/stores/styleStore');
  const start = useStyleStore.getState().styles.export.start_layout;
  if (!start || start === 'standard') return clips;
  return clips.map((c) => (c.edits?.layout ? c : { ...c, edits: { ...(c.edits ?? {}), layout: start as NonNullable<NonNullable<ClipData['edits']>['layout']> } }));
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
