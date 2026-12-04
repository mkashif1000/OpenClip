import { useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { cn } from '@/lib/cn';
import { useClipFindPrefs } from '@/lib/clipFindPrefs';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  createOwnType, defaultInstructions, deleteOwnType, findType, instructionsFor, isEdited, renameOwnType, saveInstructions, useContentTypes,
} from '@/lib/contentTypes';

const NEW = '__new';
const field = 'w-full rounded-[10px] border border-[#eceef21c] bg-[#eceef203] px-3 py-2.5 text-[13px] text-text placeholder:text-text-dim focus:border-accent focus:outline-none';

/**
 * What kind of video it is. Each kind has its own clip-finding instructions,
 * which you can read and rewrite here, or make a kind of your own.
 */
export function ContentTypeChoice({ disabled }: { disabled?: boolean }) {
  const types = useContentTypes();
  const saved = useClipFindPrefs((s) => s.genre);
  const setValue = useClipFindPrefs((s) => s.setGenre);
  const hasKey = !!useSettingsStore((s) => s.openrouterKey);
  // "Auto" needs a key (one click); without one it counts as not picked.
  const value = saved === 'auto' && !hasKey ? '' : saved;
  const [editing, setEditing] = useState(false);
  const type = findType(value);

  const builtIn = types.filter((t) => !t.own);
  const own = types.filter((t) => t.own);

  const [creating, setCreating] = useState(false);
  const pick = (id: string) => {
    if (id === NEW) { setCreating(true); setEditing(false); return; }
    setValue(id);
    setEditing(false);
    setCreating(false);
  };

  return (
    <div className="clip-choices-group">
      <label htmlFor="content-type" className="clip-choices-head">
        <span className="clip-choices-label">What kind of video is it?</span>
        <span className="clip-choices-note">Important</span>
      </label>
      <div className="relative">
        <select id="content-type" value={value} disabled={disabled} onChange={(e) => pick(e.target.value)}
          aria-describedby="content-type-why"
          className={cn(field, 'cursor-pointer appearance-none pr-9', !value && 'border-accent/60 text-text-muted')}>
          <option value="" disabled>Pick the kind of video</option>
          {hasKey && <option value="auto">Auto: the AI works it out (one click only)</option>}
          <optgroup label="Kinds of video">
            {builtIn.map((t) => <option key={t.id} value={t.id}>{t.label}: {t.hint}</option>)}
          </optgroup>
          {own.length > 0 && (
            <optgroup label="Your own">
              {own.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </optgroup>
          )}
          <option value={NEW}>+ Create your own…</option>
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
      </div>
      <p id="content-type-why" className={cn('text-xs leading-5', value ? 'text-text-dim' : 'text-accent')}>
        Picking the right kind matters most. Each kind has its own instructions for what a good clip is, which openings work and what to skip, and its own scoring. The wrong kind gives weaker clips and scores.
      </p>
      {creating ? (
        <NewTypeForm from={type && !type.own ? type.id : undefined} onCancel={() => setCreating(false)}
          onCreated={(id) => { setValue(id); setCreating(false); }} />
      ) : (
        <button type="button" onClick={() => { setCreating(true); setEditing(false); }} disabled={disabled}
          className="clip-choice inline-flex w-fit items-center gap-1.5 border-dashed">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Create your own kind with your own prompt
        </button>
      )}
      {type && !editing && !creating && (
        <p className="text-xs leading-5 text-text-dim">
          {type.own ? 'Clips are found with your own instructions.' : isEdited(type.id) ? `Clips are found with your version of the ${type.label} instructions.` : `Clips are found with instructions written for this kind of video (${type.label}).`}{' '}
          <button type="button" onClick={() => setEditing(true)} disabled={disabled} className="text-text underline underline-offset-2 hover:text-accent">
            {type.own ? 'Edit' : 'See and edit them'}
          </button>
        </p>
      )}
      {type && editing && !creating && <InstructionsEditor key={type.id} typeId={type.id} onDone={() => setEditing(false)} onDeleted={() => { setValue(''); setEditing(false); }} />}
    </div>
  );
}

const PROMPT_EXAMPLE = [
  'This video is: a cooking show. One host cooks and talks to the camera.',
  '',
  'What makes a great clip here:',
  '- A full tip or trick, from the problem to the result',
  '- The finished dish being tasted, with a reaction',
  '',
  'Never pick:',
  '- Ingredient lists or long waits while something cooks',
].join('\n');

/** A new kind of video with your own name and prompt. Nothing is saved until you press Create. */
function NewTypeForm({ from, onCancel, onCreated }: { from?: string; onCancel: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const base = from ? findType(from) : undefined;
  const ready = !!name.trim() && !!text.trim();
  const create = () => { if (ready) onCreated(createOwnType(name, text).id); };
  return (
    <div className="mt-1 grid gap-2.5 border-l-2 border-accent/40 pl-3.5">
      <p className="text-[13px] font-medium text-text">Your own kind of video</p>
      <label className="grid gap-1.5">
        <span className="text-xs text-text-muted">Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="For example: Cooking shows" autoFocus className={field + ' py-2'} />
      </label>
      <label className="grid gap-1.5">
        <span className="text-xs text-text-muted">Your prompt: tell the AI which moments to pick</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} spellCheck={false} placeholder={PROMPT_EXAMPLE} className={field + ' resize-y leading-6'} />
      </label>
      <p className="text-xs leading-5 text-text-dim">
        Write it the way you would ask a person. How many clips, their length, the scoring, the reply format and the transcript are added after it, so clips always load.
        {base && (
          <> <button type="button" onClick={() => setText(instructionsFor(base.id))} className="text-text underline underline-offset-2 hover:text-accent">Start from the {base.label} prompt</button></>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={create} disabled={!ready} className="clip-choice clip-choice--on disabled:opacity-50">Create and use it</button>
        <button type="button" onClick={onCancel} className="clip-choice">Cancel</button>
      </div>
    </div>
  );
}

function InstructionsEditor({ typeId, onDone, onDeleted }: { typeId: string; onDone: () => void; onDeleted: () => void }) {
  const type = findType(typeId)!;
  const [text, setText] = useState(() => instructionsFor(typeId));
  const [name, setName] = useState(type.label);
  const builtIn = type.own ? '' : defaultInstructions(type);
  const save = () => {
    saveInstructions(typeId, text);
    if (type.own) renameOwnType(typeId, name);
    onDone();
  };
  return (
    <div className="mt-1 grid gap-2.5 border-l-2 border-white/10 pl-3.5">
      {type.own && (
        <label className="grid gap-1.5">
          <span className="text-xs text-text-muted">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={field + ' py-2'} />
        </label>
      )}
      <label className="grid gap-1.5">
        <span className="text-xs text-text-muted">What the AI looks for{type.own ? '' : ` (${type.label})`}</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} spellCheck={false} className={field + ' resize-y leading-6'} />
      </label>
      <p className="text-xs leading-5 text-text-dim">
        This is the start of the prompt. How many clips, their length, the scoring, the reply format and the transcript are added after it, so clips always load.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={!text.trim()} className="clip-choice clip-choice--on">Save</button>
        <button type="button" onClick={onDone} className="clip-choice">Cancel</button>
        {!type.own && text.trim() !== builtIn.trim() && (
          <button type="button" onClick={() => setText(builtIn)} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Back to the built-in instructions</button>
        )}
        {type.own && (
          <button type="button" onClick={() => { deleteOwnType(typeId); onDeleted(); }} className="ml-auto text-xs text-text-muted hover:text-error">Delete this type</button>
        )}
      </div>
    </div>
  );
}
