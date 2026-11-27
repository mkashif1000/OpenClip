import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, AlertTriangle, Circle, Loader2 } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useUIStore } from '@/stores/uiStore';
import { MUSIC_BEDS } from '@/data/musicBeds';
import { MusicPanel } from '@/components/music/MusicPanel';
import { BROLL_GRADES, BROLL_TRANSITIONS } from '@viral-clipper/shared/rendering/brollFx';
import { VIDEO_FILTERS } from '@viral-clipper/shared/rendering/videoGrade';
import { TITLE_LAYOUTS } from '@viral-clipper/shared/rendering/overlays';
import type { StyleConfig } from '@/types';
import { cn } from '@/lib/cn';

type Status = 'ok' | 'warn' | 'missing' | 'info';
interface Need { id: string; label: string; why: string; status: Status; fix?: { label: string; run: () => void | Promise<void> } }

const yes = (v: unknown) => (v ? 'On' : 'Off');
const pct = (v: number | undefined, d: number) => `${Math.round((v ?? d) * 100)}%`;

/** Everything the current look uses, in plain words, grouped like the editor. */
export function describeLook(s: StyleConfig): Array<{ title: string; rows: Array<[string, string]> }> {
  const sub = s.subtitle, t = s.title, e = s.export;
  const groups: Array<{ title: string; rows: Array<[string, string]> }> = [];
  groups.push({ title: 'Captions', rows: [
    ['Font', `${sub.font_name}, ${sub.font_size ?? 'auto'}px${sub.bold ? ', bold' : ''}`],
    ['Colours', `text ${sub.primary_color}, spoken word ${sub.highlight_color}`],
    ['Words on screen', sub.words_per_page ? String(sub.words_per_page) : 'whole line'],
    ['Spoken word', sub.active_style === 'fill' ? 'karaoke fill (sweeps across)' : sub.active_style ?? 'colour'],
    ['Entrance', sub.entrance === 'blurpop' ? 'snap (blur pop)' : sub.entrance ?? 'none'],
    ['Outline / shadow', `${sub.outline_width ?? 0}px outline, shadow blur ${sub.shadow_blur ?? 0}`],
    ['Position', `${Math.round(((sub.margin_v ?? 380) / 1080) * 100)}% from the bottom, ${sub.max_width ?? 80}% wide`],
  ] });
  groups.push({ title: 'Title', rows: [
    ['Shown', t.enabled === false ? 'Off' : e.hook_card ? 'with the opening card' : t.show_seconds ? `first ${t.show_seconds}s` : 'whole clip'],
    ['Font', `${t.font_name ?? 'Inter'}, ${t.font_size ?? 'auto'}px${t.caps_bold ? ', ALL-CAPS words heavier' : ''}`],
    ['Layout', TITLE_LAYOUTS.find((l) => l.id === (t.layout ?? 'block'))?.label ?? 'Box'],
    ['Two-line headline', t.line2_color ? `second line ${t.line2_color}, ${pct(t.line2_scale, 1)} size` : 'Off'],
    ['Position', `${t.position_y ?? 20}% from the top`],
  ] });
  groups.push({ title: 'Layout and camera', rows: [
    ['Shape', `${e.width}×${e.height}`],
    ['Opening card', e.hook_card ? `${e.hook_width ?? 94}% × ${e.hook_height ?? 52}%, grows ${e.hook_seconds ? `after ${e.hook_seconds}s` : 'after the first sentence'}` : 'Off'],
    ['Camera', e.camera_style === 'punch' ? `punch-ins to ${pct(e.punch_amount, 1.7)}${e.push_in ? ' + slow push-in' : ''}` : e.auto_zoom ? `gentle zooms${e.push_in ? ' + push-in' : ''}` : 'still'],
    ['Reaction shots', yes(e.reaction_shots)],
    ['Follow the speaker', e.face_tracking === false ? 'Off' : 'On'],
    ['Frame rate', e.frame_rate ? `${e.frame_rate} fps` : 'like the video'],
  ] });
  { const adj = Object.entries(e.video_adjust ?? {}).filter(([, v]) => v).map(([k, v]) => `${k} ${(v as number) > 0 ? '+' : ''}${v}`);
    groups.push({ title: 'Colour', rows: [
      ['Filter', e.video_filter && e.video_filter !== 'none' ? `${VIDEO_FILTERS.find((f) => f.id === e.video_filter)?.label ?? e.video_filter}${e.video_filter_strength != null && e.video_filter_strength !== 100 ? ` at ${e.video_filter_strength}%` : ''}` : 'Original'],
      ['Adjustments', adj.length ? adj.join(', ') : 'None'],
    ] }); }
  groups.push({ title: 'B-roll', rows: [
    ['Comes in with', BROLL_TRANSITIONS.find((x) => x.id === (e.broll_transition ?? 'fade'))?.label ?? 'Fade'],
    ['Colour', BROLL_GRADES.find((g) => g.id === (e.broll_grade ?? 'none'))?.label ?? 'Original'],
    ['How much (AI B-roll)', e.broll_density === 'dense' ? 'a lot (short cutaways)' : e.broll_density === 'light' ? 'a little' : 'normal'],
    ['Auto B-roll on export', yes(e.broll)],
  ] });
  groups.push({ title: 'Sound', rows: [
    ['Music bed', e.music_bed ? `${MUSIC_BEDS.find((b) => b.id === e.music_bed)?.name ?? e.music_bed}, ${pct(e.music_bed_volume, 0.14)}${e.music_duck ? ', lowered under speech' : ''}` : 'None'],
    ['Loudness', e.loudness === 'shorts' ? 'loud (−14 LUFS, compressed)' : e.normalize_audio ? 'even (−16 LUFS)' : 'as recorded'],
    ['Pauses', e.pacing === 'gapless' ? 'none at all (every gap cut)' : e.remove_silences ? `cut (${e.silence_level ?? 'natural'})` : 'kept'],
    ['Sound on B-roll cuts', e.sfx_broll ? e.sfx_broll.replace(/-/g, ' ') : e.broll_sfx ? 'whoosh' : 'none'],
    ['Pops and whooshes', yes(e.sfx_auto || e.sound_effects)],
  ] });
  return groups;
}

/** What the look needs to work fully on this project, with a one-click fix where there is one. */
export async function checkNeeds(s: StyleConfig): Promise<Need[]> {
  const e = s.export;
  const project = useProjectStore.getState().currentProject;
  const settings = useSettingsStore.getState();
  const setExp = useStyleStore.getState().setExportSettings;
  const openModels = () => settings.openSettings('models');
  const needs: Need[] = [];
  const mm = await import('@/services/modelManager');
  const faceOk = await mm.isDownloaded(mm.FACE_MODEL).catch(() => false);
  const needsFace = e.camera_style === 'punch' || !!e.reaction_shots || e.face_tracking !== false;
  if (needsFace) needs.push({ id: 'face', label: 'Face detection (AI model)', status: faceOk ? 'ok' : 'missing',
    why: 'Frames the speaker, keeps punch-ins on the face, finds the listener for reaction shots and cuts people out for big words. Without it the crop stays in the middle.',
    fix: faceOk ? undefined : { label: 'Download in Settings', run: openModels } });
  if (needsFace && e.face_tracking === false) needs.push({ id: 'follow', label: '“Follow the speaker” is off', status: 'missing',
    why: 'Punch-ins and reaction shots need it.', fix: { label: 'Turn it on', run: () => setExp({ face_tracking: true }) } });
  const { loadProjectWords } = await import('@/services/wordTimeline');
  const words = project ? await loadProjectWords(project).catch(() => null) : null;
  const wordOk = words?.source === 'words';
  needs.push({ id: 'words', label: 'Word-by-word timing', status: wordOk ? 'ok' : words ? 'warn' : 'missing',
    why: wordOk ? 'The karaoke fill, highlights and B-roll land on the exact words.' : 'This project only has line timing (from subtitles), so the karaoke fill and B-roll timing are estimated. Transcribe it on this computer for exact word timing.',
    fix: wordOk ? undefined : { label: 'Go to Import', run: () => useUIStore.getState().setActiveTab('import') } });
  if (e.broll_density && !e.broll) needs.push({ id: 'autobroll', label: 'Automatic B-roll is off', status: 'warn',
    why: `This look adds ${e.broll_density === 'dense' ? 'a lot of' : 'some'} B-roll by itself on export, but automatic B-roll is turned off for this project.`,
    fix: { label: 'Turn it on', run: () => setExp({ broll: true }) } });
  if (e.broll || e.broll_density) {
    const hasKeys = !!(settings.pexelsKey || settings.pixabayKey);
    const lib = (await (await import('@/services/brollLibrary')).loadLibrary().catch(() => [])).filter((x) => x.kind !== 'audio');
    needs.push({ id: 'broll', label: 'B-roll footage source', status: hasKeys || lib.length ? 'ok' : 'warn',
      why: hasKeys ? 'Free stock footage keys are set.' : lib.length ? `Using your B-roll library (${lib.length} items).` : 'Automatic B-roll needs free Pexels or Pixabay keys, or your own library. Without them it only uses what you add by hand.',
      fix: hasKeys ? undefined : { label: 'Add free keys', run: () => settings.openSettings('footage') } });
  }
  if (e.camera_style === 'punch') {
    const h = Math.min(project?.video_file?.width ?? 0, project?.video_file?.height ?? 0);
    const gentle = (e.punch_amount ?? 1.7) <= 1.4;
    needs.push({ id: 'res', label: 'Sharp close-ups', status: h >= 1400 || (h && gentle) ? 'ok' : h ? 'warn' : 'info',
      why: h ? `Your video is ${project!.video_file!.width}×${project!.video_file!.height}. Punch-ins to ${pct(e.punch_amount, 1.7)} look soft below 1440p; 4K sources stay sharp.` : 'Punch-ins look sharpest from 1440p or 4K recordings.',
      fix: h && h < 1400 && !gentle ? { label: 'Use a smaller close-up', run: () => setExp({ punch_amount: 1.35 }) } : undefined });
  }
  if (e.reaction_shots) needs.push({ id: 'two', label: 'Both people in the shot', status: 'info',
    why: 'Reaction shots cut to the listener when they are in the same frame as the speaker. They show in the export (the preview keeps the speaker).' });
  const fonts = [s.subtitle.font_name, s.title.font_name].filter(Boolean) as string[];
  const { ensureFontsLoaded } = await import('@/services/fontLoader');
  await ensureFontsLoaded(fonts).catch(() => {});
  const fontsOk = fonts.every((f) => document.fonts.check(`16px '${f}'`));
  needs.push({ id: 'fonts', label: 'Fonts', status: fontsOk ? 'ok' : 'warn',
    why: fontsOk ? `${[...new Set(fonts)].join(', ')} loaded.` : `${[...new Set(fonts)].join(', ')} load from Google Fonts the first time; connect to the internet once.` });
  if (e.music_bed) {
    const own = project?.music_tracks?.some((tr) => tr.selected);
    needs.push({ id: 'music', label: 'Music bed', status: 'ok', why: own ? 'Your project music plays instead of the template’s bed.' : 'Built in, nothing to add.' });
  }
  return needs;
}

/** The settings people change most, right in the window (the full editor has the rest). */
function QuickSettings() {
  const e = useStyleStore((st) => st.styles.export);
  const set = useStyleStore((st) => st.setExportSettings);
  const chip = (on: boolean) => cn('rounded-full px-2.5 py-1 text-[11px] font-medium ring-1', on ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text');
  const row = 'flex flex-wrap items-center gap-1.5';
  const sounds: Array<[string, string]> = [['none', 'None'], ['whoosh-fast-soft', 'Soft whoosh'], ['whoosh-medium-medium', 'Whoosh'], ['swish-medium', 'Swish'], ['reverse-whoosh-short-soft', 'Reverse whoosh'], ['pop-small-in', 'Pop']];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2 rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-dim">Music</p>
        <div className={row}>
          {[{ id: 'none', name: 'None' }, ...MUSIC_BEDS].map((b) => (
            <button key={b.id} type="button" className={chip((e.music_bed ?? 'none') === b.id)} onClick={() => set({ music_bed: b.id === 'none' ? undefined : b.id })}>{b.name}</button>
          ))}
        </div>
        {e.music_bed && <label className="flex items-center gap-2 text-xs text-text-muted">Volume
          <input type="range" min={2} max={60} value={Math.round((e.music_bed_volume ?? 0.14) * 100)} onChange={(ev) => set({ music_bed_volume: Number(ev.target.value) / 100 })} className="flex-1 accent-[var(--color-accent)]" />
          <span className="w-8 text-right text-text">{Math.round((e.music_bed_volume ?? 0.14) * 100)}%</span></label>}
        <label className="flex items-center justify-between text-xs text-text-muted">Lower it while someone talks
          <input type="checkbox" checked={!!e.music_duck} onChange={(ev) => set({ music_duck: ev.target.checked || undefined })} /></label>
        <details className="text-xs text-text-muted"><summary className="cursor-pointer">Use your own music instead</summary>
          <div className="pt-2"><MusicPanel onTrackSelect={() => {}} /></div></details>
      </div>
      <div className="space-y-2 rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-dim">Sound effects</p>
        <p className="text-xs text-text-muted">On every B-roll cut</p>
        <div className={row}>
          {sounds.map(([id, label]) => (
            <button key={id} type="button" className={chip((e.sfx_broll ?? 'none') === id)}
              onClick={() => { set({ sfx_broll: id === 'none' ? undefined : id }); if (id !== 'none') void import('@/lib/sfxSounds').then((m) => m.playSfx(id)); }}>{label}</button>
          ))}
        </div>
        <label className="flex items-center justify-between text-xs text-text-muted">Pops on emoji, whooshes on zoom-ins
          <input type="checkbox" checked={!!e.sfx_auto} onChange={(ev) => set({ sfx_auto: ev.target.checked || undefined })} /></label>
        <p className="text-xs text-text-dim">Place any of 320 sounds yourself in Edit → Sounds.</p>
      </div>
      <div className="space-y-2 rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-dim">Camera and opening</p>
        <div className={row}>
          {([['off', 'Still'], ['subtle', 'Gentle zooms'], ['punch', 'Punch-ins']] as const).map(([id, label]) => {
            const cur = e.camera_style === 'punch' ? 'punch' : e.auto_zoom ? 'subtle' : 'off';
            return <button key={id} type="button" className={chip(cur === id)} onClick={() => set(id === 'off' ? { auto_zoom: false, camera_style: undefined } : id === 'subtle' ? { auto_zoom: true, camera_style: 'subtle' } : { camera_style: 'punch' })}>{label}</button>;
          })}
        </div>
        <label className="flex items-center justify-between text-xs text-text-muted">Opening card that grows to full screen
          <input type="checkbox" checked={!!e.hook_card} onChange={(ev) => set({ hook_card: ev.target.checked })} /></label>
        <label className="flex items-center justify-between text-xs text-text-muted">Reaction shots
          <input type="checkbox" checked={!!e.reaction_shots} onChange={(ev) => set({ reaction_shots: ev.target.checked || undefined })} /></label>
      </div>
      <div className="space-y-2 rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-dim">B-roll and pacing</p>
        <div className={row}>
          {BROLL_TRANSITIONS.map((t) => <button key={t.id} type="button" className={chip((e.broll_transition ?? 'fade') === t.id)} onClick={() => set({ broll_transition: t.id })}>{t.label}</button>)}
        </div>
        <div className={row}>
          {([['light', 'A little'], ['normal', 'Normal'], ['dense', 'A lot']] as const).map(([id, label]) => <button key={id} type="button" className={chip((e.broll_density ?? 'normal') === id)} onClick={() => set({ broll_density: id })}>{label} B-roll</button>)}
        </div>
        <label className="flex items-center justify-between text-xs text-text-muted">No pauses at all
          <input type="checkbox" checked={e.pacing === 'gapless'} onChange={(ev) => set({ pacing: ev.target.checked ? 'gapless' : undefined })} /></label>
        <label className="flex items-center justify-between text-xs text-text-muted">Loud like shorts (−14 LUFS)
          <input type="checkbox" checked={e.loudness === 'shorts'} onChange={(ev) => set({ loudness: ev.target.checked ? 'shorts' : undefined })} /></label>
      </div>
    </div>
  );
}

export function TemplateDetailsModal({ open, onClose, title, withSettings }: { open: boolean; onClose: () => void; title?: string; withSettings?: boolean }) {
  const styles = useStyleStore((s) => s.styles);
  const settingsOpen = useSettingsStore((s) => s.settingsOpen);
  const [needs, setNeeds] = useState<Need[] | null>(null);
  const [tick, setTick] = useState(0);
  const [filling, setFilling] = useState<string | null>(null);
  useEffect(() => {
    if (!open || settingsOpen) return;
    let live = true;
    setNeeds(null);
    void checkNeeds(styles).then((n) => { if (live) setNeeds(n); });
    return () => { live = false; };
  }, [open, styles, settingsOpen, tick]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  const icon = (st: Status) => st === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
    : st === 'info' ? <Circle className="h-4 w-4 shrink-0 text-text-dim" />
    : <AlertTriangle className={cn('h-4 w-4 shrink-0', st === 'missing' ? 'text-error' : 'text-warning')} />;
  const todo = needs?.filter((n) => n.status === 'missing' || n.status === 'warn').length ?? 0;
  const fill = async () => {
    setFilling('Filling in…');
    try {
      const { fillTemplate } = await import('@/lib/templateFill');
      const r = await fillTemplate(setFilling);
      setFilling(r.settings || r.brollItems
        ? `Done: ${r.settings ? `${r.settings} setting${r.settings > 1 ? 's' : ''} changed` : ''}${r.settings && r.brollItems ? ', ' : ''}${r.brollItems ? `${r.brollItems} B-roll pieces added to ${r.brollClips} clip${r.brollClips > 1 ? 's' : ''}` : ''}. What’s left needs you.`
        : 'Nothing more to fill in automatically. What’s left needs you.');
      setTick((t) => t + 1);
    } catch (e) { setFilling((e as Error).message || 'Couldn’t fill everything in.'); }
  };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Template details" className="flex max-h-[90dvh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10">
        <header className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">{title ?? 'Template details'}</h2>
            <p className="text-xs text-text-dim">{withSettings ? 'Change it here; everything else is in Templates → Captions, Title and Layout. Save it as your own template to keep it.' : 'Everything this look uses, and what it needs to work fully on this project.'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {withSettings && <section><h3 className="mb-2 text-sm font-semibold text-text">Settings</h3><QuickSettings /></section>}
          <section>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-text">What it needs {needs && <span className={cn('ml-1 text-xs font-normal', todo ? 'text-warning' : 'text-success')}>{todo ? `${todo} to sort out` : 'all set'}</span>}</h3>
              <button type="button" onClick={() => void fill()} disabled={!!filling && filling.endsWith('…')}
                title="Turns on what this look relies on and adds B-roll to every clip that has none (your library first, then free stock)"
                className="ml-auto rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">Fill in what I can</button>
            </div>
            {filling && <p role="status" className="mb-2 text-xs text-text-muted">{filling}</p>}
            {!needs ? <p className="flex items-center gap-2 text-xs text-text-dim"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking…</p> : (
              <ul className="space-y-2">
                {needs.map((n) => (
                  <li key={n.id} className="flex items-start gap-3 rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
                    {icon(n.status)}
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-text">{n.label}</p>
                      <p className="text-xs leading-5 text-text-dim">{n.why}</p>
                    </div>
                    {n.fix && <button type="button" onClick={() => { void Promise.resolve(n.fix!.run()).then(() => setTick((v) => v + 1)); }}
                      className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black">{n.fix.label}</button>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold text-text">All settings</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {describeLook(styles).map((g) => (
                <div key={g.title} className="rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-text-dim">{g.title}</p>
                  <dl className="space-y-1">
                    {g.rows.map(([k, v], i) => (
                      <div key={i} className="flex gap-2 text-xs"><dt className="w-36 shrink-0 text-text-muted">{k}</dt><dd className="min-w-0 flex-1 break-words text-text">{v}</dd></div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-text-dim">Change any of these in Templates (Captions, Title, Layout), then save it as your own template.</p>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
