import { useEffect, useRef, useState } from 'react';
import { Copy, Loader2, MessageCircleQuestion, Plus, Send, Check } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { stampToSec } from '@/lib/clipAssist';

interface Turn { q: string; a: string }

/** "[12:05–13:40]" style ranges in an answer. */
const RANGE = /\[?\(?(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:–|-|to)\s*(\d{1,2}:\d{2}(?::\d{2})?)\)?\]?/g;

export function rangesIn(text: string): Array<{ start: number; end: number; label: string; index: number }> {
  const out: Array<{ start: number; end: number; label: string; index: number }> = [];
  for (const m of text.matchAll(RANGE)) {
    const start = stampToSec(m[1]), end = stampToSec(m[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= 600) out.push({ start, end, label: `${m[1]}–${m[2]}`, index: m.index ?? 0 });
  }
  return out;
}

const SUGGESTED = [
  'What are the 3 most surprising things said?',
  'Where do they talk about money?',
  'Find every story or anecdote',
  'What is the strongest opinion in this video?',
];

function systemPrompt(transcript: string): string {
  return `You answer questions about one video using ONLY its timestamped transcript below. Be brief and concrete.
Whenever you mention a moment, cite it as a time range in square brackets, like [12:05–13:40], taken from the transcript. Ranges should be self-contained moments of 15–90 seconds that start at the beginning of a sentence, so they work as short clips.
If the transcript doesn't cover the question, say so.

Transcript:
${transcript}`;
}

/**
 * Ask your video: questions about the transcript, answered with time ranges
 * that turn into clips in one click. Uses the free AI model when one is
 * connected; otherwise copy the question to any chatbot and paste the answer.
 */
export function AskVideo() {
  const project = useProjectStore((s) => s.currentProject);
  const hasAI = useSettingsStore((s) => !!s.openrouterKey);
  const addClip = useClipStore((s) => s.addClip);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const [copied, setCopied] = useState(false);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const transcript = useRef<string | null>(null);
  const srtId = project?.srt_file?.path;
  useEffect(() => { transcript.current = null; setTurns([]); setAdded(new Set()); }, [srtId]);

  if (!srtId) return null;

  const getTranscript = async () => {
    if (transcript.current) return transcript.current;
    const { buildTranscriptForPrompt } = await import('@/services/clipDetector');
    const { text } = await buildTranscriptForPrompt(srtId, project?.visual_notes_off ? undefined : project?.visual_notes);
    transcript.current = text;
    return text;
  };

  const ask = async (question = q) => {
    const text = question.trim();
    if (!text) return;
    setError(null); setBusy(true);
    try {
      const { chat } = await import('@/services/openRouter');
      const history = turns.flatMap((t) => [{ role: 'user' as const, content: t.q }, { role: 'assistant' as const, content: t.a }]);
      const r = await chat([{ role: 'system', content: systemPrompt(await getTranscript()) }, ...history, { role: 'user', content: text }], { temperature: 0.3 });
      setTurns((t) => [...t, { q: text, a: r.text.trim() }]);
      setQ('');
    } catch (e) { setError((e as Error).message || 'The AI request failed.'); }
    finally { setBusy(false); }
  };

  const copyPrompt = async () => {
    const text = `${systemPrompt(await getTranscript())}\n\nQuestion: ${q.trim() || SUGGESTED[0]}`;
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  };

  const makeClip = async (r: { start: number; end: number; label: string }, question: string) => {
    await addClip({ title: question.replace(/\?$/, '').slice(0, 60), start_time: r.start, end_time: r.end });
    setAdded((s) => new Set(s).add(`${question}|${r.label}`));
  };

  const Answer = ({ t }: { t: Turn }) => {
    const ranges = rangesIn(t.a);
    return (
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium text-text">{t.q}</p>
        <p className="whitespace-pre-wrap text-[13px] leading-5 text-text-muted">{t.a}</p>
        {ranges.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {ranges.map((r) => {
              const done = added.has(`${t.q}|${r.label}`);
              return (
                <button key={`${r.label}-${r.index}`} type="button" disabled={done} onClick={() => void makeClip(r, t.q)}
                  className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs text-text hover:bg-white/15 disabled:bg-success/15 disabled:text-success">
                  {done ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />} {done ? 'Clip added' : 'Make clip'} {r.label}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-white/10 bg-white/[.03]">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left">
        <MessageCircleQuestion className="h-4 w-4 shrink-0 text-text-muted" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-text">Ask your video</span>
          <span className="block text-xs text-text-dim">Ask anything about it; every moment in the answer becomes a clip in one click.</span>
        </span>
      </button>
      {open && (
        <div className="space-y-3 border-t border-white/[.07] px-3.5 py-3">
          {turns.map((t, i) => <Answer key={i} t={t} />)}
          <div className="flex flex-wrap gap-1.5">
            {!turns.length && SUGGESTED.map((s) => (
              <button key={s} type="button" onClick={() => (hasAI ? void ask(s) : setQ(s))} disabled={busy} className="rounded-full bg-black/30 px-2.5 py-1 text-xs text-text-muted ring-1 ring-white/10 hover:text-text">{s}</button>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); if (hasAI) void ask(); }} className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Where do they disagree?" aria-label="Ask your video"
              className="h-9 min-w-0 flex-1 rounded-lg bg-black/25 px-2.5 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
            {hasAI ? (
              <button type="submit" disabled={busy || !q.trim()} aria-label="Ask" className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-black disabled:opacity-40">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Ask
              </button>
            ) : (
              <button type="button" onClick={() => void copyPrompt()} className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-black">
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy for chatbot'}
              </button>
            )}
          </form>
          {!hasAI && (
            <div className="space-y-1.5">
              <p className="text-xs text-text-dim">Paste it into any free chatbot, then paste the answer here. (Or connect a free AI model in Settings → AI chat to ask right here.)</p>
              <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={3} placeholder="Paste the chatbot’s answer" aria-label="Chatbot answer"
                className="w-full resize-y rounded-lg bg-black/25 px-2.5 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
              <button type="button" disabled={!paste.trim()} onClick={() => { setTurns((t) => [...t, { q: q.trim() || 'Your question', a: paste.trim() }]); setPaste(''); }}
                className="rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-40">Show moments</button>
            </div>
          )}
          {error && <p role="alert" className="text-xs text-error">{error}</p>}
        </div>
      )}
    </div>
  );
}
