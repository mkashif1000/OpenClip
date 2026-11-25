import { useEffect, useState } from 'react';
import { Bot, Check, ExternalLink, Eye, EyeOff, Image as ImageIcon, Info, Loader2, Minus, Plus, TriangleAlert } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { OPENROUTER_FREE, checkKey, rankedFreeModels } from '@/services/openRouter';
import type { RankedModel } from '@/lib/modelRanking';
import { cn } from '@/lib/cn';

/**
 * Settings → AI chat: an optional OpenRouter key. Without it everything works
 * with copy and paste into any free chatbot; with it, clip finding and the
 * follow-ups run with one click on a free model.
 */
export function AiChatPanel() {
  const { openrouterKey, setOpenrouterKey, openrouterModel, setOpenrouterModel } = useSettingsStore();
  const [draft, setDraft] = useState(openrouterKey);
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [models, setModels] = useState<RankedModel[] | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    rankedFreeModels(ctrl.signal).then(setModels).catch(() => setModels([]));
    return () => ctrl.abort();
  }, []);

  const save = async () => {
    const key = draft.trim();
    if (!key) return;
    setChecking(true);
    const r = await checkKey(key);
    setChecking(false);
    setStatus({ ok: r.ok, text: r.message });
    if (r.ok) { setOpenrouterKey(key); setShow(false); }
  };

  return (
    <div className="space-y-5 text-sm">
      <header>
        <h2 className="text-lg font-semibold text-text">AI chat</h2>
        <p className="mt-1 text-[13px] text-text-muted">Optional. Without a key you copy a prompt into any free chatbot and paste the reply back. With a free OpenRouter key, OpenClip does that for you in one click.</p>
      </header>

      <section className="space-y-3 rounded-xl bg-white/[0.03] p-4 ring-1 ring-white/[0.07]">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06]"><Bot className="h-4 w-4 text-text-muted" aria-hidden="true" /></span>
          <h3 className="flex-1 text-sm font-semibold text-text">OpenRouter</h3>
          <span className={cn('rounded-md px-2 py-0.5 text-xs', openrouterKey ? 'bg-success/15 text-success' : 'bg-white/[0.05] text-text-dim')}>
            {openrouterKey ? 'Connected' : 'Not set up'}
          </span>
        </div>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label htmlFor="or-key" className="text-xs text-text-muted">OpenRouter API key</label>
          <div className="flex gap-2">
            <div className="flex min-w-0 flex-1 items-center rounded-lg bg-black/25 ring-1 ring-white/10 focus-within:ring-accent">
              <input id="or-key" type={show ? 'text' : 'password'} value={draft} onChange={(e) => { setDraft(e.target.value); setStatus(null); }}
                placeholder="sk-or-…" autoComplete="off" spellCheck={false}
                className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-[13px] text-text outline-none" />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide OpenRouter key' : 'Show OpenRouter key'} className="px-2.5 text-text-dim hover:text-text">
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <button disabled={!draft.trim() || checking || draft.trim() === openrouterKey}
              className="flex items-center gap-1.5 rounded-lg bg-white px-3.5 text-xs font-semibold text-black disabled:opacity-40">
              {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save and check
            </button>
          </div>
          {status && <p role="status" className={cn('flex items-center gap-1.5 text-xs', status.ok ? 'text-success' : 'text-error')}>{status.ok ? <Check className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}{status.text}</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-text-muted hover:text-text">Get a free key <ExternalLink className="h-3 w-3" /></a>
            {openrouterKey && <button type="button" onClick={() => { setOpenrouterKey(''); setDraft(''); setStatus({ ok: true, text: 'Key removed from this browser.' }); }} className="text-text-muted underline underline-offset-2 hover:text-error">Remove key</button>}
          </div>
        </form>

        <ModelPicker models={models} value={openrouterModel} onChange={setOpenrouterModel} showAll={showAll} onShowAll={() => setShowAll(true)} />
      </section>

      <div className="flex gap-2.5 rounded-xl bg-white/[0.03] p-3.5 text-xs leading-5 text-text-muted ring-1 ring-white/[0.07]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          Free models are limited to about 20 requests a minute and 50 a day on a new account (1,000 a day after a one-time $10 top-up). Each “Find clips” or follow-up uses one request.
          Your transcript is sent to OpenRouter and the model’s provider; some free providers may keep prompts. The key is stored only in this browser.
        </p>
      </div>
    </div>
  );
}

function ModelPicker({ models, value, onChange, showAll, onShowAll }: {
  models: RankedModel[] | null; value: string; onChange: (id: string) => void; showAll: boolean; onShowAll: () => void;
}) {
  const best = models?.[0];
  const shown = models ? (showAll ? models : models.slice(0, 5)) : [];
  const option = (id: string, title: React.ReactNode, body: React.ReactNode, key = id) => (
    <label key={key} className={cn('flex cursor-pointer gap-3 rounded-xl p-3 ring-1 transition-colors',
      value === id ? 'bg-accent/[0.08] ring-accent/70' : 'ring-white/[0.08] hover:ring-white/20')}>
      <input type="radio" name="or-model" checked={value === id} onChange={() => onChange(id)} className="mt-1 accent-[var(--color-accent)]" />
      <span className="min-w-0 flex-1">{title}{body}</span>
    </label>
  );
  return (
    <fieldset className="space-y-2 pt-1">
      <legend className="mb-2 text-xs text-text-muted">Model</legend>
      {option('', <span className="block text-[13px] font-semibold text-text">Best available <span className="ml-1 rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-medium text-accent">Recommended</span></span>,
        <span className="mt-0.5 block text-xs text-text-dim">{best ? `Right now: ${best.name}. Switches automatically as free models change.` : 'Uses the strongest free model listed right now.'}</span>)}
      {models === null && <p className="flex items-center gap-1.5 px-1 text-xs text-text-dim"><Loader2 className="h-3 w-3 animate-spin" /> Loading free models…</p>}
      {shown.map((m) => option(m.id,
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] font-semibold text-text">
          {m.name}
          {m.tag && <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', m.tag === 'Best pick' ? 'bg-success/15 text-success' : 'bg-white/[0.07] text-text-muted')}>{m.tag}</span>}
          {m.images && <span className="flex items-center gap-1 rounded bg-white/[0.07] px-1.5 py-0.5 text-[11px] font-medium text-text-muted"><ImageIcon className="h-3 w-3" aria-hidden="true" />Sees images</span>}
          {m.index != null && <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[11px] font-medium text-text-muted" title="Artificial Analysis Intelligence Index">AA {m.index}</span>}
          <span className="ml-auto text-[11px] font-normal tabular-nums text-text-dim">{m.context >= 1000 ? `${Math.round(m.context / 1000)}k` : m.context} tokens</span>
        </span>,
        <span className="mt-1.5 block space-y-0.5 text-xs leading-5">
          {m.pros.map((p) => <span key={p} className="flex gap-1.5 text-text-muted"><Plus className="mt-1 h-3 w-3 shrink-0 text-success" aria-label="Pro" />{p}</span>)}
          {m.cons.map((c) => <span key={c} className="flex gap-1.5 text-text-dim"><Minus className="mt-1 h-3 w-3 shrink-0 text-warning" aria-label="Con" />{c}</span>)}
        </span>))}
      {models && models.length > 5 && !showAll && (
        <button type="button" onClick={onShowAll} className="px-1 text-xs text-text-muted underline underline-offset-2 hover:text-text">Show all {models.length} free models</button>
      )}
      {option(OPENROUTER_FREE, <span className="block text-[13px] font-semibold text-text">Any free model</span>,
        <span className="mt-0.5 block text-xs text-text-dim">OpenRouter picks whichever free model is available. Most reliable to get an answer; quality varies.</span>)}
      {value && value !== OPENROUTER_FREE && models && !models.some((m) => m.id === value) && (
        <p className="px-1 text-xs text-warning">Your chosen model ({value}) isn’t listed as free any more. Pick another, or use Best available.</p>
      )}
      <p className="px-1 text-xs text-text-dim">If a model is busy or gone, OpenClip tries once more with “Any free model”.</p>
    </fieldset>
  );
}
