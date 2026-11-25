import { useMemo } from 'react';
import { AlertTriangle, Mic } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { VOICES } from '@/services/ttsService';
import { voiceModel } from '@/services/modelManager';
import { languageName } from '@/services/translationService';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';

/**
 * Heavy, optional dubbing: a local voice reads the translated captions over a
 * quiet copy of the original audio. Shown only when a translated caption
 * language is picked and a voice exists for it.
 */
export function DubControl({ language, disabled }: { language: string; disabled?: boolean }) {
  const dubVoice = useStyleStore((s) => s.styles.export.dub_voice);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const voices = useMemo(() => VOICES.filter((v) => v.languageCode === language), [language]);
  // Only a voice for this language counts (switching language turns dubbing off).
  const current = voices.find((v) => v.id === dubVoice) ?? null;
  const model = useMemo(() => (current ? voiceModel(current.id, current.name, current.sizeMB) : null), [current]);
  const { ready } = useModelStatus(model);

  if (language === 'original') return null;
  if (!voices.length) {
    return <p className="mt-2 ml-11 text-xs text-text-dim">Dubbing isn’t available for {languageName(language)} yet (no free local voice).</p>;
  }

  return (
    <div className="mt-3 ml-11 space-y-2 rounded-lg bg-white/[0.035] p-3">
      <label className="flex items-center gap-2 text-[13px] font-medium text-text">
        <input
          type="checkbox"
          checked={!!current}
          disabled={disabled}
          onChange={(e) => setExportSettings({ dub_voice: e.target.checked ? voices[0].id : undefined })}
          className="h-4 w-4 accent-[var(--color-accent)]"
        />
        <Mic className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
        Dub the audio into {languageName(language)}
      </label>
      {current && (
        <>
          <select
            aria-label="Dubbing voice"
            value={current.id}
            disabled={disabled}
            onChange={(e) => setExportSettings({ dub_voice: e.target.value })}
            className="w-full rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text"
          >
            {voices.map((v) => <option key={v.id} value={v.id}>{v.name} · {v.sizeMB} MB</option>)}
          </select>
          {ready === false && model && <ModelPrompt model={model} compact />}
          <p className="flex gap-2 text-xs leading-5 text-text">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
            <span>
              Heavy and rough: a synthetic voice reads each translated line at its caption’s time, sped up to 30 % to fit,
              over the original at low volume. It won’t match the speaker’s voice or lips, and adds about 1–3 seconds of
              work per caption line to each export.
            </span>
          </p>
        </>
      )}
    </div>
  );
}
