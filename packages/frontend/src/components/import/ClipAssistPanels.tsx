import { useState } from 'react';
import { Check, Copy, Heart, ListTree, Loader2, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/cn';
import { RETRY_CHIPS, moreLikeText, type Topic } from '@/lib/clipAssist';
import type { ClipData } from '@/types';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/choice';

const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
  }
}

function CopyButton({ text, label, disabled }: { text: string; label: string; disabled?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" disabled={disabled} onClick={() => { void copyText(text); setDone(true); setTimeout(() => setDone(false), 2000); }}
      className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-40">
      {done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />} {done ? 'Copied' : label}
    </button>
  );
}

/** Topics first: list the video's chapters, tick some, and the clip prompt looks only there. */
type TopicsProps = {
  auto: boolean; prompt: string; topics: Topic[] | null; picked: number[]; onPicked: (p: number[]) => void;
  onRun: () => void; onPasted: (text: string) => void; busy: boolean; error: string | null; disabled?: boolean;
};

export function TopicsPicker(props: TopicsProps) {
  const { topics, picked } = props;
  return (
    <details className="rounded-xl bg-white/[0.03] p-3.5 ring-1 ring-white/[0.07]" open={!!topics?.length}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-[13px] font-semibold text-text [&::-webkit-details-marker]:hidden">
        <ListTree className="h-4 w-4 text-text-muted" aria-hidden="true" />
        Pick topics first <span className="font-normal text-text-dim">(optional)</span>
        {picked.length > 0 && <span className="ml-auto rounded-md bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">{picked.length} picked</span>}
      </summary>
      <div className="mt-3"><TopicsBody {...props} /></div>
    </details>
  );
}

/**
 * The topics flow on its own. With a key: one button lists the topics. With
 * copy and paste: copy a short topics prompt into the same chatbot, paste its
 * list back, tick the topics, and the clip prompt only includes those parts.
 */
export function TopicsBody({ auto, prompt, topics, picked, onPicked, onRun, onPasted, busy, error, disabled }: TopicsProps) {
  const [paste, setPaste] = useState('');
  const n = 'grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 text-[11px] font-semibold tabular-nums text-text';
  return (
      <div className="space-y-3">
        {auto ? (
          <button type="button" onClick={onRun} disabled={busy || disabled}
            className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ListTree className="h-3.5 w-3.5" />} {topics ? 'Find topics again' : 'Find topics'}
          </button>
        ) : (
          <ol className="space-y-3 text-[13px] text-text-muted">
            <li className="flex gap-2.5"><span className={n}>a</span>
              <div className="min-w-0 flex-1 space-y-2">
                <p>Copy the topics prompt and send it to any chatbot. It asks only for a list of the topics in your video.</p>
                <CopyButton text={prompt} label="Copy topics prompt" disabled={disabled} />
              </div>
            </li>
            <li className="flex gap-2.5"><span className={n}>b</span>
              <div className="min-w-0 flex-1 space-y-2">
                <p>Paste the chatbot’s list of topics here.</p>
                <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={2} aria-label="Topics reply"
                  placeholder="Paste the topic list here…"
                  className="w-full resize-y rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-text focus:border-white/30 focus:outline-none" />
                <button type="button" disabled={!paste.trim()} onClick={() => onPasted(paste)}
                  className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-40">Use these topics</button>
              </div>
            </li>
            <li className="flex gap-2.5"><span className={n}>c</span>
              <p className="min-w-0 flex-1">Tick the topics you want. The clip prompt then includes only those parts of the video.</p>
            </li>
          </ol>
        )}
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
        {topics && topics.length > 0 && (
          <fieldset className="space-y-1">
            <legend className="mb-1 flex w-full items-center justify-between text-xs text-text-muted">
              Tick the topics to search
              <span className="flex gap-3">
                <button type="button" className="underline-offset-2 hover:underline" onClick={() => onPicked(topics.map((_, i) => i))}>All</button>
                <button type="button" className="underline-offset-2 hover:underline" onClick={() => onPicked([])}>None</button>
              </span>
            </legend>
            {topics.map((t, i) => (
              <label key={i} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] hover:bg-white/[0.04]">
                <input type="checkbox" checked={picked.includes(i)} className="accent-[var(--color-accent)]"
                  onChange={(e) => onPicked(e.target.checked ? [...picked, i].sort((a, b) => a - b) : picked.filter((x) => x !== i))} />
                <span className="w-24 shrink-0 tabular-nums text-xs text-text-dim">{fmt(t.start)}–{fmt(t.end)}</span>
                <span className="min-w-0 flex-1 truncate text-text">{t.title}</span>
              </label>
            ))}
            <p className="pt-1 text-xs text-text-dim">{picked.length ? 'Clips will come only from the ticked topics.' : 'Nothing ticked: the whole video is searched.'}</p>
          </fieldset>
        )}
      </div>
  );
}

/** Taste note: what your past choices say you like, added to the prompt. */
export function TasteToggle({ note, on, onChange, onForget }: { note: string; on: boolean; onChange: (v: boolean) => void; onForget: () => void }) {
  if (!note) return null;
  return (
    <div className="mt-3 rounded-lg bg-white/[0.03] p-3 ring-1 ring-white/[0.07]">
      <div className="flex items-center justify-between gap-3 text-[13px] text-text">
        <span className="flex items-center gap-2"><Heart className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" /> Use what I liked before</span>
        <Switch label="Use what I liked before" on={on} onChange={onChange} />
      </div>
      <p className="mt-1.5 text-xs leading-5 text-text-dim">{note}</p>
      <button type="button" onClick={onForget} className="mt-1 text-xs text-text-muted underline underline-offset-2 hover:text-text">Forget this</button>
    </div>
  );
}

/** After clips arrive: one-tap feedback that asks again. */
export function RetryPanel({ clips, auto, busy, followUp, onRun }: {
  clips: ClipData[]; auto: boolean; busy: boolean;
  /** Copy mode: the follow-up text for the same chat, once built. */
  followUp: { sameChat: string; fresh: string } | null;
  onRun: (feedback: string[]) => void;
}) {
  const [chips, setChips] = useState<string[]>([]);
  const [like, setLike] = useState<string>('');
  const [custom, setCustom] = useState('');
  const feedback = [
    ...RETRY_CHIPS.filter((c) => chips.includes(c.id)).map((c) => c.text),
    ...(like ? [(() => { const c = clips.find((x) => x.clip_id === like); return c ? moreLikeText(c.index, c.edits?.customTitle ?? c.title) : ''; })()].filter(Boolean) : []),
    ...(custom.trim() ? [custom.trim()] : []),
  ];
  return (
    <div className="ai-clip-step rounded-xl border border-white/8 bg-white/[0.03] p-3.5">
      <p className="text-[13px] font-semibold text-text">Not quite right?</p>
      <p className="mb-3 text-[13px] text-text-dim">Tell it what to change and ask again. Your current clips are replaced.</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Feedback">
        {RETRY_CHIPS.map((c) => (
          <button key={c.id} type="button" aria-pressed={chips.includes(c.id)}
            onClick={() => setChips((v) => (v.includes(c.id) ? v.filter((x) => x !== c.id) : [...v, c.id]))}
            className={cn('rounded-full px-3 py-1.5 text-xs font-medium ring-1', chips.includes(c.id) ? 'bg-accent text-[#16181d] ring-accent' : 'bg-white/[0.04] text-text-muted ring-white/10 hover:text-text')}>
            {c.label}
          </button>
        ))}
        <Select ariaLabel="More like a clip" size="sm" value={like} onChange={setLike} placeholder="More like…" className="rounded-full"
          options={[{ value: '', label: 'No preference' }, ...clips.map((c) => ({ value: c.clip_id, label: `Clip ${c.index}: ${(c.edits?.customTitle ?? c.title).slice(0, 40)}` }))]} />
      </div>
      <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Anything else? e.g. Only the parts about hiring"
        aria-label="Other feedback"
        className="mt-2.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-[13px] text-text placeholder:text-text-dim focus:border-white/30 focus:outline-none" />
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="button" disabled={!feedback.length || busy} onClick={() => onRun(feedback)}
          className="flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black disabled:opacity-40">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} {auto ? 'Ask again' : 'Make the follow-up'}
        </button>
      </div>
      {!auto && followUp && (
        <div className="mt-3 space-y-2 rounded-lg bg-black/20 p-3 text-xs text-text-muted">
          <p>Paste this into the <strong className="text-text">same chat</strong>, then paste its reply in step 3 above.</p>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={followUp.sameChat} label="Copy follow-up" />
            <CopyButton text={followUp.fresh} label="Lost the chat? Copy a full prompt" />
          </div>
        </div>
      )}
    </div>
  );
}
