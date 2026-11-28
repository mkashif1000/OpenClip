import { cn } from '@/lib/cn';
import { useProjectStore } from '@/stores/projectStore';
import { COUNT_PRESETS, LENGTH_PRESETS, autoClipCount, useClipFindPrefs } from '@/lib/clipFindPrefs';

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

/** How many clips and how long: asked before anything runs. */
export function ClipChoices({ disabled }: { disabled?: boolean }) {
  const { count, minLen, maxLen, setCount, setLength } = useClipFindPrefs();
  const duration = useProjectStore((s) => s.currentProject?.video_file?.duration);
  const auto = autoClipCount(duration);

  const counts: Array<{ id: 'auto' | number; label: string; title?: string }> = [
    { id: 'auto', label: 'Auto', title: `About ${auto} for this video` },
    ...COUNT_PRESETS.map((n) => ({ id: n as number, label: String(n) })),
  ];
  if (count !== 'auto' && !COUNT_PRESETS.includes(count as (typeof COUNT_PRESETS)[number])) counts.push({ id: count, label: String(count) });

  const preset = LENGTH_PRESETS.find((p) => p.min === minLen && p.max === maxLen);
  const lengths: Array<{ id: string; label: string }> = LENGTH_PRESETS.map((p) => ({ id: p.id, label: p.label }));
  if (!preset) lengths.push({ id: 'custom', label: `${minLen}–${maxLen} s` });

  return (
    <fieldset className="clip-choices" disabled={disabled}>
      <div className="clip-choices-group">
        <div className="clip-choices-head">
          <span className="clip-choices-label">How many clips</span>
          <span className="clip-choices-note">{count === 'auto' ? `About ${auto} for this video` : `Up to ${count}`}</span>
        </div>
        <ChoiceRow label="How many clips" value={count} options={counts} onPick={setCount} />
      </div>
      <div className="clip-choices-group">
        <div className="clip-choices-head">
          <span className="clip-choices-label">Clip length</span>
          <span className="clip-choices-note">{minLen}–{maxLen} seconds each</span>
        </div>
        <ChoiceRow label="Clip length" value={preset?.id ?? 'custom'} options={lengths}
          onPick={(id) => { const p = LENGTH_PRESETS.find((x) => x.id === id); if (p) setLength(p.min, p.max); }} />
      </div>
    </fieldset>
  );
}
