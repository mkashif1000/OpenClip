/**
 * Sound packs: the brand kit picks one (and can change single moments), and
 * the Library makes your own from the sound effects you uploaded.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Select, type SelectOption } from '@/components/ui/Select';
import { FieldLabel, Pills } from '@/components/ui/choice';
import { useExport } from '@/components/brandkit/KitPanels';
import { useClipStore } from '@/stores/clipStore';
import { useStyleStore } from '@/stores/styleStore';
import {
  BUILTIN_PACKS, SFX_MOMENTS, createPack, deletePack, kitPack, sfxSoundFor, updatePack, usePacks,
  type SfxMoment, type SfxPack,
} from '@/lib/sfxPacks';
import { QUICK_PICKS, loadSfxCatalog, playSfx, sfxLabel, userSfx } from '@/lib/sfxSounds';
import { onLibraryChange } from '@/services/brollLibrary';

const TILE = 'rounded-lg ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent';
const TILE_ON = 'bg-accent/[0.06] text-text ring-accent/70';
const TILE_OFF = 'text-text-muted ring-white/[0.08] hover:text-text hover:ring-white/20';

/** Re-render once the built-in catalogue (names) and your sounds are loaded. */
function useSfxNames(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    void loadSfxCatalog().then(() => setN((x) => x + 1)).catch(() => {});
    const on = () => setN((x) => x + 1);
    window.addEventListener('openclip:sfx-changed', on);
    const offLib = onLibraryChange(on);
    return () => { window.removeEventListener('openclip:sfx-changed', on); offLib(); };
  }, []);
  return n;
}

function SoundPlay({ sound, name }: { sound: string; name: string }) {
  return (
    <button type="button" onClick={() => void playSfx(sound)} aria-label={`Play ${name}`} title="Listen"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.06] hover:text-text">
      <Play className="h-3.5 w-3.5" fill="currentColor" aria-hidden />
    </button>
  );
}

/** Plays a few of a pack's sounds one after another. */
function usePackPreview() {
  const [playing, setPlaying] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  const stop = () => { timers.current.forEach(clearTimeout); timers.current = []; setPlaying(null); };
  const play = (pack: SfxPack) => {
    if (playing === pack.id) { stop(); return; }
    stop();
    setPlaying(pack.id);
    const order: SfxMoment[] = ['text', 'zoom', 'money', 'win', 'big'];
    const sounds = order.map((m) => pack.sounds[m] ?? BUILTIN_PACKS[0].sounds[m]!).filter(Boolean);
    sounds.forEach((s, i) => timers.current.push(window.setTimeout(() => void playSfx(s, 0.8), i * 650)));
    timers.current.push(window.setTimeout(() => setPlaying(null), sounds.length * 650 + 300));
  };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  return { playing, play };
}

/** The sounds a moment can use: this pack's, the other packs', quick picks and yours. */
function soundOptions(moment: SfxMoment, packs: SfxPack[], current: string | null): Array<SelectOption<string>> {
  const seen = new Set<string>();
  const out: Array<SelectOption<string>> = [];
  const push = (value: string, group: string) => {
    if (seen.has(value)) return;
    seen.add(value);
    out.push({ value, label: sfxLabel(value), text: sfxLabel(value), group });
  };
  if (current) push(current, 'Now');
  for (const p of packs) if (p.sounds[moment]) push(p.sounds[moment]!, 'From the packs');
  for (const id of QUICK_PICKS) push(id, 'More sounds');
  for (const u of userSfx()) push(`file:${u.fileId}`, 'Your sounds');
  return out;
}

/** Turn the kit's automatic sounds into placed sounds again on every clip (yours are kept). */
function useRepickOnChange() {
  const [exp] = useExport();
  const key = JSON.stringify([exp.sfx_pack, exp.sfx_moments, exp.sfx_amount, exp.sfx_broll]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = window.setTimeout(() => {
      void import('@/lib/smartSfx').then(({ withSmartSfx }) => {
        const { clips, updateClip } = useClipStore.getState();
        const styles = useStyleStore.getState().styles;
        for (const c of clips) {
          if (!c.edits?.sfxFilled) continue;
          void updateClip(c.clip_id, { edits: { ...(c.edits ?? {}), ...withSmartSfx(c, styles.export, { title: styles.title.enabled !== false && !!c.title }) } });
        }
      });
    }, 400);
    return () => clearTimeout(t);
  }, [key]);
}

/** The brand kit's sound effects: pack, how often, and each moment. */
export function KitSfxPanel() {
  const [exp, set] = useExport();
  const packs = usePacks();
  useSfxNames();
  useRepickOnChange();
  const preview = usePackPreview();
  const [making, setMaking] = useState<string | null>(null);
  const pack = kitPack(exp, packs);
  const on = !!exp.sfx_auto || !!exp.sound_effects || !!exp.sfx_broll;
  const all = !!exp.sfx_auto || !!exp.sound_effects;

  const pickPack = (p: SfxPack) => set({ sfx_pack: p.id === 'standard' ? undefined : p.id, sfx_moments: undefined,
    ...(exp.sfx_broll ? { sfx_broll: p.sounds.broll ?? BUILTIN_PACKS[0].sounds.broll } : {}) });
  const setMoment = (m: SfxMoment, v: string | false) => {
    if (m === 'broll') { set({ sfx_broll: v === false ? undefined : v }); return; }
    const next = { ...(exp.sfx_moments ?? {}) };
    const packSound = pack.sounds[m] ?? BUILTIN_PACKS[0].sounds[m];
    if (v === packSound) delete next[m]; else next[m] = v;
    set({ sfx_moments: Object.keys(next).length ? next : undefined });
  };
  const changed = !!exp.sfx_moments && Object.keys(exp.sfx_moments).length > 0;
  const editing = making ? packs.find((p) => p.id === making && p.own) : undefined;

  return (
    <fieldset disabled={!on} aria-label="Sound effect settings" className={cn('m-0 min-w-0 space-y-6 border-0 p-0 transition-opacity', !on && 'opacity-40')}>
      <div>
        <FieldLabel>Sound pack</FieldLabel>
        <div role="radiogroup" aria-label="Sound pack" className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2">
          {packs.map((p) => {
            const sel = p.id === pack.id;
            return (
              <div key={p.id} className={cn(TILE, 'flex items-center gap-1 pr-1', sel ? TILE_ON : TILE_OFF)}>
                <button type="button" role="radio" aria-checked={sel} onClick={() => pickPack(p)} className="min-w-0 flex-1 rounded-lg px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent">
                  <span className="block truncate text-[13px] font-medium text-text">{p.name}</span>
                  <span className="block truncate text-[11px] text-text-dim">{p.about}</span>
                </button>
                <button type="button" onClick={() => preview.play(p)} aria-label={preview.playing === p.id ? `Stop ${p.name}` : `Play ${p.name}`} title="Listen"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.06] hover:text-text">
                  {preview.playing === p.id ? <Pause className="h-3.5 w-3.5" fill="currentColor" /> : <Play className="h-3.5 w-3.5" fill="currentColor" />}
                </button>
              </div>
            );
          })}
          <button type="button" onClick={() => setMaking(createPack('My sounds').id)}
            className={cn(TILE, 'flex items-center justify-center gap-1.5 border border-dashed border-white/[0.14] px-3 py-2.5 text-[13px] font-medium text-text-muted ring-0 hover:border-white/30 hover:text-text')}>
            <Plus className="h-4 w-4" aria-hidden /> New pack
          </button>
        </div>
        {(editing || pack.own) && <div className="mt-3"><SfxPackEditor pack={editing ?? pack} onDone={() => setMaking(null)} /></div>}
      </div>

      {all && (
        <div><FieldLabel>How often</FieldLabel>
          <Pills label="How often sounds play" value={exp.sfx_amount ?? 'normal'} onChange={(v) => set({ sfx_amount: v === 'normal' ? undefined : v })}
            options={[{ value: 'light', label: 'A little' }, { value: 'normal', label: 'Some' }, { value: 'dense', label: 'A lot' }]} />
          <p className="mt-2 text-xs leading-5 text-text-dim">{exp.sfx_amount === 'light' ? 'A sound on what’s said every 9 seconds at most.' : exp.sfx_amount === 'dense' ? 'A sound on what’s said as often as every 2.5 seconds.' : 'A sound on what’s said every 5 seconds at most.'}</p>
        </div>
      )}

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <FieldLabel>What gets a sound</FieldLabel>
          {changed && <button type="button" onClick={() => set({ sfx_moments: undefined })} className="text-xs font-medium text-text-muted hover:text-text">Use the pack’s sounds</button>}
        </div>
        {(['words', 'edits'] as const).filter((g) => SFX_MOMENTS.some((m) => m.group === g && (all || m.id === 'broll'))).map((g) => (
          <div key={g}>
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-text-dim">{g === 'words' ? 'When it’s said' : 'When something happens on screen'}</p>
            <div>
              {SFX_MOMENTS.filter((m) => m.group === g && (all || m.id === 'broll')).map((m) => {
                const sound = sfxSoundFor(m.id, exp, packs);
                const fallback = m.id === 'broll' ? (pack.sounds.broll ?? 'whoosh-fast-soft') : (pack.sounds[m.id] ?? BUILTIN_PACKS[0].sounds[m.id]!);
                return (
                  <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/[0.05] py-2.5 last:border-0">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                      <input type="checkbox" checked={!!sound} onChange={(e) => setMoment(m.id, e.target.checked ? fallback : false)} className="peer sr-only" />
                      <span aria-hidden className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border peer-focus-visible:ring-2 peer-focus-visible:ring-accent', sound ? 'border-accent bg-accent text-[#1a1408]' : 'border-white/30')}>{sound && <Check className="h-3 w-3" strokeWidth={3} />}</span>
                      <span className="min-w-0">
                        <span className="block text-[13px] text-text">{m.label}</span>
                        <span className="block truncate text-[11px] text-text-dim">{m.hint}</span>
                      </span>
                    </label>
                    <div className={cn('flex items-center gap-1', !sound && 'pointer-events-none opacity-40')}>
                      <Select ariaLabel={`Sound for ${m.label}`} size="sm" className="w-[170px]" value={sound ?? fallback} disabled={!sound}
                        onChange={(v) => { setMoment(m.id, v); void playSfx(v); }} options={soundOptions(m.id, packs, sound ?? fallback)} />
                      <SoundPlay sound={sound ?? fallback} name={m.label} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** Your pack: its name and a sound from your library for each moment (empty ones use Standard's). */
export function SfxPackEditor({ pack, onDone }: { pack: SfxPack; onDone?: () => void }) {
  useSfxNames();
  const [name, setName] = useState(pack.name);
  useEffect(() => setName(pack.name), [pack.id, pack.name]);
  const mine = userSfx();
  const options = useMemo<Array<SelectOption<string>>>(() => [
    { value: '', label: 'Standard pack’s sound', text: 'Standard pack’s sound' },
    ...mine.map((u) => ({ value: `file:${u.fileId}`, label: u.label, text: u.label })),
  ], [mine.map((u) => u.fileId).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const setSound = (m: SfxMoment, v: string) => {
    const next = { ...pack.sounds };
    if (v) next[m] = v; else delete next[m];
    updatePack(pack.id, { sounds: next });
    if (v) void playSfx(v);
  };
  return (
    <section aria-label={`Sound pack ${pack.name}`} className="space-y-3 rounded-xl bg-black/20 p-3 ring-1 ring-white/[0.08]">
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Pack name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && updatePack(pack.id, { name: name.trim() })}
          className="h-9 min-w-0 flex-1 basis-40 rounded-lg bg-input px-3 text-[13px] text-text outline-none ring-1 ring-white/[0.1] focus:ring-white/30" />
        <button type="button" onClick={() => { deletePack(pack.id); onDone?.(); }}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-text-muted ring-1 ring-white/[0.1] hover:text-error">
          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete pack
        </button>
        {onDone && <button type="button" onClick={onDone} className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">Done</button>}
      </div>
      {!mine.length && <p className="text-xs leading-5 text-text-dim">Upload sound effects to your library (Library → Sounds) to put them in this pack. Until then it plays the Standard pack’s sounds.</p>}
      <div>
        {SFX_MOMENTS.filter((m) => m.id !== 'broll').map((m) => {
          const v = pack.sounds[m.id] ?? '';
          return (
            <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-white/[0.05] py-2 last:border-0">
              <span className="min-w-0 flex-1 text-[13px] text-text">{m.label}</span>
              <Select ariaLabel={`${pack.name}: sound for ${m.label}`} size="sm" className="w-[190px]" value={v} onChange={(x) => setSound(m.id, x)} options={options} />
              <SoundPlay sound={v || BUILTIN_PACKS[0].sounds[m.id]!} name={m.label} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Library → Sounds: your packs. */
export function SfxPacksManager() {
  const packs = usePacks().filter((p) => p.own);
  const [open, setOpen] = useState<string | null>(null);
  const cur = packs.find((p) => p.id === open);
  return (
    <section aria-label="Sound packs" className="space-y-3">
      <div>
        <h3 className="text-[13px] font-semibold text-text">Sound packs</h3>
        <p className="mt-0.5 text-xs leading-5 text-text-dim">Put your sound effects together: one for money, one for a win, one when the camera zooms… Any brand kit can play your pack.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {packs.map((p) => (
          <button key={p.id} type="button" aria-pressed={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}
            className={cn(TILE, 'px-3 py-2 text-[13px] font-medium', open === p.id ? TILE_ON : TILE_OFF)}>
            {p.name} <span className="text-[11px] font-normal text-text-dim">· {Object.keys(p.sounds).length} of {SFX_MOMENTS.length - 1}</span>
          </button>
        ))}
        <button type="button" onClick={() => setOpen(createPack('My sounds').id)}
          className={cn(TILE, 'inline-flex items-center gap-1.5 border border-dashed border-white/[0.14] px-3 py-2 text-[13px] font-medium text-text-muted ring-0 hover:border-white/30 hover:text-text')}>
          <Plus className="h-4 w-4" aria-hidden /> New pack
        </button>
      </div>
      {cur && <SfxPackEditor pack={cur} onDone={() => setOpen(null)} />}
    </section>
  );
}
