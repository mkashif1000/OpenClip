import { useState } from 'react';
import { cn } from '@/lib/cn';
import { useProjectStore } from '@/stores/projectStore';
import { COUNT_PRESETS, LENGTH_PRESETS, autoClipCount, useClipFindPrefs } from '@/lib/clipFindPrefs';
import { ContentTypeChoice } from './ContentTypeChoice';

/** A row of choices; one is picked. Large enough to tap on a phone. */
function ChoiceRow<T extends string | number>({ label, value, options, onPick }: {
  label: string;
  value: T | null;
  options: Array<{ id: T; label: string; title?: string }>;
  onPick: (id: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="clip-choice-row">
      {options.map((o) => (
        <button key={String(o.id)} type="button" role="radio" aria-checked={value === o.id} title={o.title}
          onClick={() => onPick(o.id)}
          className={cn('clip-choice', value === o.id && 'clip-choice--on')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A small whole-number field; keeps what you type and only saves numbers in range. */
function NumberBox({ label, value, min, max, suffix, onChange }: {
  label: string; value: number; min: number; max: number; suffix?: string; onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); setDraft(String(value)); }
  return (
    <label className="clip-custom-field">
      <span>{label}</span>
      <span className="clip-custom-input">
        <input type="number" inputMode="numeric" min={min} max={max} value={draft} aria-label={label}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Math.round(Number(e.target.value));
            if (e.target.value !== '' && Number.isFinite(n) && n >= min && n <= max) onChange(n);
          }}
          onBlur={() => setDraft(String(value))} />
        {suffix && <span aria-hidden="true">{suffix}</span>}
      </span>
    </label>
  );
}

type CountId = 'auto' | 'custom' | number;

/** How many clips and how long: asked before anything runs. */
export function ClipChoices({ disabled }: { disabled?: boolean }) {
  const { count, minLen, maxLen, setCount, setLength } = useClipFindPrefs();
  const duration = useProjectStore((s) => s.currentProject?.video_file?.duration);
  const auto = autoClipCount(duration);

  const countIsPreset = count === 'auto' || (COUNT_PRESETS as readonly number[]).includes(count);
  const [countCustom, setCountCustom] = useState(!countIsPreset);
  const countValue: CountId = countCustom ? 'custom' : count;
  const counts: Array<{ id: CountId; label: string; title?: string }> = [
    { id: 'auto', label: 'Auto', title: `About ${auto} for this video` },
    ...COUNT_PRESETS.map((n) => ({ id: n as number, label: String(n) })),
    { id: 'custom', label: 'Custom' },
  ];

  const preset = LENGTH_PRESETS.find((p) => p.min === minLen && p.max === maxLen);
  const [lenCustom, setLenCustom] = useState(!preset);
  const lengthValue = lenCustom ? 'custom' : (preset?.id ?? 'custom');
  const lengths = [...LENGTH_PRESETS.map((p) => ({ id: p.id as string, label: p.label })), { id: 'custom', label: 'Custom' }];

  const countNote = count === 'auto' ? `About ${auto} for this video` : `${count} ${count === 1 ? 'clip' : 'clips'}`;

  return (
    <fieldset className="clip-choices" disabled={disabled}>
      <ContentTypeChoice disabled={disabled} />
      <div className="clip-choices-group">
        <div className="clip-choices-head">
          <span className="clip-choices-label">How many clips</span>
          <span className="clip-choices-note">{countNote}</span>
        </div>
        <ChoiceRow label="How many clips" value={countValue} options={counts}
          onPick={(id) => {
            if (id === 'custom') { setCountCustom(true); if (count === 'auto') setCount(auto); return; }
            setCountCustom(false); setCount(id);
          }} />
        {countCustom && typeof count === 'number' && (
          <div className="clip-custom">
            <NumberBox label="Number of clips" value={count} min={1} max={50} onChange={setCount} />
          </div>
        )}
      </div>
      <div className="clip-choices-group">
        <div className="clip-choices-head">
          <span className="clip-choices-label">Clip length</span>
          <span className="clip-choices-note">{minLen}–{maxLen} seconds each</span>
        </div>
        <ChoiceRow label="Clip length" value={lengthValue} options={lengths}
          onPick={(id) => {
            if (id === 'custom') { setLenCustom(true); return; }
            const p = LENGTH_PRESETS.find((x) => x.id === id);
            if (p) { setLenCustom(false); setLength(p.min, p.max); }
          }} />
        {lenCustom && (
          <div className="clip-custom">
            <NumberBox label="Shortest" value={minLen} min={5} max={600} suffix="s" onChange={(v) => setLength(v, Math.max(v, maxLen))} />
            <NumberBox label="Longest" value={maxLen} min={5} max={600} suffix="s" onChange={(v) => setLength(Math.min(minLen, v), v)} />
          </div>
        )}
      </div>
    </fieldset>
  );
}
