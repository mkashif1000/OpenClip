import { useMemo, useRef, useState } from 'react';
import { Languages, Loader2 } from 'lucide-react';
import { useClipStore } from '@/stores/clipStore';
import { useStyleStore } from '@/stores/styleStore';
import { cn } from '@/lib/cn';
import { MODEL_SIZE_MB, TRANSLATE_SOURCES, TRANSLATE_TARGETS, languageName, pairFor, pairLabel } from '@/services/translationService';
import { translationModel } from '@/services/modelManager';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import { DubControl } from './DubControl';

const SPOKEN_EN = 'en';

/**
 * Caption language: show the original captions or a translation made on this
 * computer with a small local model. Translations are stored per clip, so
 * switching back and forth is instant once a language is done.
 */
export function TranslatePanel({ disabled }: { disabled?: boolean }) {
  const clips = useClipStore((s) => s.clips);
  const updateClip = useClipStore((s) => s.updateClip);
  const language = useStyleStore((s) => s.styles.export.caption_language ?? 'original');
  const setExportSettings = useStyleStore((s) => s.setExportSettings);

  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(SPOKEN_EN);
  const [to, setTo] = useState('es');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const done = new Set<string>();
  for (const c of clips) for (const k of Object.keys(c.translations ?? {})) done.add(k);
  const doneList = [...done];
  const withCaptions = clips.filter((c) => c.entries.length > 0);

  const openPanel = () => setOpen((o) => !o);
  const missing = language === 'original' ? 0 : withCaptions.filter((c) => !c.translations?.[language]).length;

  const target = from === SPOKEN_EN ? to : 'en';
  const pair = pairFor(from, target);
  const pairModel = useMemo(() => translationModel(pair, pairLabel(pair)), [pair]);
  const { ready: pairReady } = useModelStatus(pairModel);

  const run = async () => {
    if (!withCaptions.length) return;
    const langs = await import('@/services/translationService');
    setError(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const result = await langs.translateClips({
        clips: withCaptions, from, to: target, signal: ctrl.signal,
        onProgress: (p) => setBusy(p.detail),
      });
      for (const c of withCaptions) {
        const lines = result[c.clip_id];
        if (lines) await updateClip(c.clip_id, { translations: { ...(c.translations ?? {}), [target]: lines } });
      }
      setExportSettings({ caption_language: target });
      setOpen(false);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.error('Translation failed:', err);
        setError('The translation model couldn’t run. Check your connection for the one-time download, then try again.');
      }
    } finally {
      setBusy(null);
      abortRef.current = null;
      void import('@/services/translationService').then((m) => m.releaseTranslator());
    }
  };

  return (
    <div className="py-3.5">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-text-muted">
          <Languages className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor="caption-language" className="text-sm font-medium leading-tight text-text">Caption language</label>
          <p className="mt-1 text-[13px] leading-snug text-text-dim">Translated on this computer with a small free model.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              id="caption-language"
              value={language}
              disabled={disabled}
              onChange={(e) => setExportSettings({ caption_language: e.target.value })}
              className="min-w-0 flex-1 rounded-lg border border-border-light bg-input px-3 py-2 text-[13px] text-text focus:border-accent focus:outline-none disabled:opacity-50"
            >
              <option value="original">Original</option>
              {doneList.map((code) => <option key={code} value={code}>{languageName(code)}</option>)}
            </select>
            <button
              type="button"
              onClick={openPanel}
              disabled={disabled || !!busy}
              aria-expanded={open}
              className="rounded-lg border border-border-light px-3 py-2 text-[13px] font-medium text-text hover:bg-white/[0.05] disabled:opacity-50"
            >
              Translate…
            </button>
          </div>
        </div>
      </div>

      {!open && <DubControl language={language} disabled={disabled} />}

      {missing > 0 && !open && (
        <p className="mt-2 ml-11 text-xs text-warning">{missing} {missing === 1 ? 'clip doesn’t' : 'clips don’t'} have {languageName(language)} captions yet and will export in the original language. <button type="button" className="underline underline-offset-2" onClick={() => { if (language !== 'en') { setFrom('en'); setTo(language); } setOpen(true); }}>Translate them</button></p>
      )}

      {open && (
        <div className="mt-3 ml-11 space-y-3 rounded-lg bg-white/[0.035] p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-text-muted">
              Spoken language
              <select value={from} onChange={(e) => setFrom(e.target.value)} disabled={!!busy}
                className="mt-1 w-full rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text">
                <option value={SPOKEN_EN}>English</option>
                {TRANSLATE_SOURCES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
              </select>
            </label>
            <label className="text-xs text-text-muted">
              Translate to
              <select value={target} onChange={(e) => setTo(e.target.value)} disabled={!!busy || from !== SPOKEN_EN}
                className="mt-1 w-full rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text disabled:opacity-60">
                {from === SPOKEN_EN
                  ? TRANSLATE_TARGETS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)
                  : <option value="en">English</option>}
              </select>
            </label>
          </div>
          {pairReady === false && <ModelPrompt model={pairModel} compact />}
          <p className="text-xs leading-5 text-text-dim">
            Each language pair is a separate {MODEL_SIZE_MB} MB model that runs on this computer.
            Keywords and emoji from the AI stay in the original language.
          </p>
          {error && <p role="alert" className="text-xs text-error">{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void run()}
              disabled={!!busy || !withCaptions.length || pairReady !== true}
              className={cn('inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold', 'bg-white text-black disabled:opacity-50')}
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {busy ? 'Translating…' : `Translate ${withCaptions.length} ${withCaptions.length === 1 ? 'clip' : 'clips'}`}
            </button>
            {busy && <button type="button" onClick={() => abortRef.current?.abort()} className="text-xs text-text-muted underline underline-offset-2">Cancel</button>}
          </div>
          {busy && <p className="text-xs tabular text-text-muted" aria-live="polite">{busy}</p>}
        </div>
      )}
    </div>
  );
}
