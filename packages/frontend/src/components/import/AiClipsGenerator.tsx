/**
 * "Get clips with AI — free, no API key" flow.
 *
 * 1. The user tweaks options (extra instructions, how many clips, titles y/n).
 * 2. Clicks "Copy Prompt" — the prompt (instructions + timestamped transcript)
 *    goes to the clipboard. Buttons open the famous free chatbots.
 * 3. The user pastes the prompt into a chatbot, copies the JSON reply, and
 *    pastes it back here. "Load Clips" sanitizes + parses it (tolerating code
 *    fences, prose, smart quotes, trailing commas) and loads the clips.
 */

import { musicChoices } from '@/lib/music';
import { usePlaylists } from '@/services/playlists';
import { useLibrary } from '@/components/broll/BrollLibrary';
import { libraryHint } from '@/services/brollLibrary';
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import {
  Copy, Check, ArrowRight, ExternalLink, Loader2, ClipboardPaste, AlertTriangle, ChevronUp, ChevronDown, Bookmark, X, MousePointerClick, KeyRound, Search, Film,
} from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { useUIStore } from '@/stores/uiStore';
import { buildClipPrompt, buildTypeGuessPrompt, parseTypeGuess, CHATBOTS } from '@/lib/clipPrompt';
import { findType, useContentTypes, instructionsFor } from '@/lib/contentTypes';
import { loadSavedPrompts, saveSavedPrompts, type SavedPrompt } from '@/lib/savedPrompts';
import { useSettingsStore } from '@/stores/settingsStore';
import { useClipFindPrefs, resolveClipCount } from '@/lib/clipFindPrefs';
import { QuickModelPicker } from './QuickModelPicker';
import {
  buildTopicsPrompt, parseTopics, filterTranscript, buildRetryMessage, retryAsExtra, splitTranscript, LONG_TRANSCRIPT_WORDS,
  loadTaste, tasteNote, recordTaste, clearTaste, type Topic,
} from '@/lib/clipAssist';
import type { ChatMessage } from '@/services/openRouter';
import { TopicsPicker, TopicsBody, TasteToggle, RetryPanel } from './ClipAssistPanels';
import { Switch } from '@/components/ui/choice';
import { sanitizeAndParseClipsJson } from '@/lib/clipJsonParse';

const NL = String.fromCharCode(10);

/**
 * Lets the setup page's Get clips button start the clip finder: it can run
 * once the finder is ready (with a key: the transcript is loaded; copy and
 * paste: a chatbot reply is pasted).
 */
export const useClipFinder = create<{ mode: 'auto' | 'paste'; ready: boolean; busy: boolean; run: () => void }>(() => ({
  mode: 'paste', ready: false, busy: false, run: () => {},
}));

export function AiClipsGenerator({ onContinue, continueLabel = 'Edit Clips', onBusyChange, appearance = 'default', externalRun = false }: {
  onContinue?: () => void; continueLabel?: string; onBusyChange?: (busy: boolean) => void; appearance?: 'default' | 'quick';
  /** The page has its own Get clips button (setup page): hide the Find clips and Load clips buttons here. */
  externalRun?: boolean;
} = {}) {
  const project = useProjectStore((s) => s.currentProject);
  const loadClipsFromParsed = useClipStore((s) => s.loadClipsFromParsed);
  const setActiveTab = useUIStore((s) => s.setActiveTab);

  const srtId = project?.srt_file?.path ?? null;

  const [transcript, setTranscript] = useState<string>('');
  const [words, setWords] = useState(0);
  const [loadingTranscript, setLoadingTranscript] = useState(false);

  const [extra, setExtra] = useState('');
  // What kind of video it is (picked on the setup page, remembered). "Auto" works
  // only with a key: a small first request says what kind it is.
  const typeChoice = useClipFindPrefs((s) => s.genre);
  const [guessed, setGuessed] = useState<string | null>(null);
  const typeId = typeChoice === 'auto' ? (guessed ?? undefined) : (typeChoice || undefined);
  const goal = typeId ?? 'auto';
  useContentTypes(); // re-render when you edit a type's instructions
  const typesVersion = typeId ? instructionsFor(typeId) : '';
  const moments = useClipFindPrefs((s) => s.moments.trim());
  const [savedPrompts, setSavedPrompts] = useState<SavedPrompt[]>(loadSavedPrompts);
  const [naming, setNaming] = useState(false);
  const [promptName, setPromptName] = useState('');
  const savePrompt = () => {
    if (!promptName.trim() || !extra.trim()) return;
    const next = [...savedPrompts, { id: crypto.randomUUID(), name: promptName.trim(), text: extra.trim(), goal }];
    setSavedPrompts(next); saveSavedPrompts(next); setNaming(false); setPromptName('');
  };
  const removePrompt = (id: string) => { const next = savedPrompts.filter((p) => p.id !== id); setSavedPrompts(next); saveSavedPrompts(next); };
  // How many and how long: the same choices as the Get clips card (remembered).
  const prefs = useClipFindPrefs();
  const numClips = resolveClipCount(prefs.count, project?.video_file?.duration);
  const { minLen, maxLen, titles: wantTitles } = prefs;
  const setNumClips = (v: number) => prefs.setCount(v);
  const setMinLen = (v: number) => prefs.setLength(v, maxLen);
  const setMaxLen = (v: number) => prefs.setLength(minLen, v);
  const setWantTitles = prefs.setTitles;

  // Optional OpenRouter key: one-click runs instead of copy and paste.
  const openrouterKey = useSettingsStore((s) => s.openrouterKey);
  const auto = !!openrouterKey;
  const [manual, setManual] = useState(false);
  const [topicsWanted, setTopicsWanted] = useState(false);
  const clips = useClipStore((s) => s.clips);
  const [runError, setRunError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const session = useRef<ChatMessage[] | null>(null);
  // Topics first.
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [topicsBusy, setTopicsBusy] = useState(false);
  const [topicsError, setTopicsError] = useState<string | null>(null);
  // Taste note.
  const [taste, setTaste] = useState(() => tasteNote(loadTaste()));
  const [useTaste, setUseTaste] = useState(true);
  // Copy-mode follow-up.
  const [followUp, setFollowUp] = useState<{ sameChat: string; fresh: string } | null>(null);

  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); }, [busy, onBusyChange]);
  // "Get clips" asked for clips: start as soon as the transcript is ready (only
  // with a key; without one, the copy-and-paste steps are shown instead).
  const autoFindClips = useUIStore((s) => s.autoFindClips);
  useEffect(() => {
    if (!autoFindClips || !auto || busy || loadingTranscript || !transcript) return;
    useUIStore.getState().setAutoFindClips(false);
    void findAuto();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFindClips, auto, busy, loadingTranscript, transcript]);

  // Build the transcript once the SRT exists.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!srtId) { setTranscript(''); return; }
      setLoadingTranscript(true);
      try {
        const { buildTranscriptForPrompt } = await import('@/services/clipDetector');
        const { text, words: w } = await buildTranscriptForPrompt(srtId, project?.visual_notes_off ? undefined : project?.visual_notes);
        if (!cancelled) { setTranscript(text); setWords(w); }
      } catch (err) {
        console.warn('Transcript build failed:', err);
        if (!cancelled) setTranscript('');
      } finally {
        if (!cancelled) setLoadingTranscript(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srtId, project?.visual_notes, project?.visual_notes_off]);

  const libItems = useLibrary();
  const libHint = useMemo(() => libraryHint(libItems ?? []), [libItems]);
  const ranges = useMemo(() => (topics ?? []).filter((_, i) => picked.includes(i)), [topics, picked]);
  const usedTranscript = useMemo(() => filterTranscript(transcript, ranges), [transcript, ranges]);
  const combinedExtra = useMemo(() => [
    useTaste && taste ? `What this creator liked before: ${taste}` : '',
    libHint,
    ranges.length ? `Only pick clips from these topics: ${ranges.map((r) => r.title).join('; ')}.` : '',
    moments ? `Moments to include: ${moments}` : '',
    extra,
  ].filter(Boolean).join(NL), [useTaste, taste, ranges, extra, libHint, moments]);
  // Brand kit music, Auto Hook, and Narrative multi-section mode flow right into the prompt.
  const kitExport = useStyleStore((s) => s.styles.export);
  const autoHook = !!kitExport.auto_hook;
  const narrativeClip = !!kitExport.narrative_clip;
  const projectTracks = useProjectStore((s) => s.currentProject?.music_tracks);
  const playlists = usePlaylists();
  const trackNames = useMemo(() => musicChoices(kitExport, projectTracks ?? [], playlists).map((t) => t.filename), [kitExport, projectTracks, playlists]);
  const musicTracks = trackNames.length ? trackNames : undefined;
  const musicKey = musicTracks?.join('|') ?? '';
  const buildPrompt = (more = '', tid = typeId) => buildClipPrompt({
    transcript: usedTranscript, numClips, wantTitles, minLen, maxLen,
    extra: [combinedExtra, more].filter(Boolean).join(NL), typeId: tid, musicTracks, autoHook, narrativeClip,
  });
  const prompt = useMemo(
    () => buildPrompt(),
    [usedTranscript, numClips, wantTitles, minLen, maxLen, combinedExtra, typeId, musicKey, autoHook, narrativeClip, typesVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const topicsPrompt = useMemo(() => buildTopicsPrompt(transcript), [transcript]);

  // Long videos (about an hour of speech or more): split into parts so free
  // chatbots can read every word. Replies from all parts are combined.
  const usedWords = useMemo(() => usedTranscript.split(/\s+/).filter(Boolean).length, [usedTranscript]);
  const parts = useMemo(() => (usedWords > LONG_TRANSCRIPT_WORDS ? splitTranscript(usedTranscript) : []), [usedTranscript, usedWords]);
  /** Which part the prompt is for; -1 = the whole video in one prompt (for chatbots that read long text). */
  const [partIdx, setPartIdx] = useState(0);
  const inParts = parts.length > 0 && partIdx >= 0;
  const totalMin = parts.length ? Math.ceil(parts[parts.length - 1].end / 60) : 0;
  const partReplies = useRef<Record<number, unknown[]>>({});
  useEffect(() => { partReplies.current = {}; setPartIdx(0); }, [parts.length, srtId]);
  const partPrompt = (i: number, tid = typeId) => {
    const part = parts[i];
    // Each part offers a few more than its share; the best ones across all parts are kept.
    const share = Math.max(2, Math.ceil((numClips * part.words) / Math.max(usedWords, 1)) + 1);
    return buildClipPrompt({ transcript: part.text, numClips: share, wantTitles, minLen, maxLen, typeId: tid, musicTracks, autoHook, narrativeClip,
      extra: [combinedExtra, `This is part ${i + 1} of ${parts.length} of a long video; pick the best moments from this part only.`].filter(Boolean).join(NL) });
  };
  /** Load the clips from every part answered so far (one combined list). */
  const loadParts = async (via?: string, tid = typeId) => {
    const all = Object.keys(partReplies.current).sort((a, b) => Number(a) - Number(b)).flatMap((k) => partReplies.current[Number(k)]);
    const count = await loadClipsFromParsed(all, { typeId: tid, keep: numClips });
    const answered = Object.keys(partReplies.current).length;
    setSuccess(`Loaded ${count} clip${count === 1 ? '' : 's'} from ${answered} of ${parts.length} parts${via ? ` (${via})` : ''}.`);
    return count;
  };

  /** Parse a chatbot reply and load its clips (shared by paste and OpenRouter). */
  const applyReply = async (text: string, via?: string, tid = typeId): Promise<boolean> => {
    const parsed = sanitizeAndParseClipsJson(text);
    if (!parsed.ok) { setError(parsed.error ?? 'The reply wasn’t valid clip JSON. Try again.'); return false; }
    let count = 0;
    try {
      count = await loadClipsFromParsed(parsed.data, { typeId: tid, keep: numClips });
    } catch (err) {
      setError((err as Error)?.message || 'The clips could not be loaded. Try again.');
      return false;
    }
    if (count === 0) { setError('The reply had clips, but none fit this video: their start and end times are outside it or too short. Make sure the reply is for this video, then paste it again.'); return false; }
    setSuccess(`Loaded ${count} clip${count === 1 ? '' : 's'}${via ? ` from ${via}` : ''}.${parsed.warning ? ` ${parsed.warning}` : ''}`);
    return true;
  };

  const runAuto = async (messages: ChatMessage[], tid = typeId) => {
    setError(null); setSuccess(null); setRunError(null); setBusy(true);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const { chat } = await import('@/services/openRouter');
      const { text, model } = await chat(messages, { signal: ctrl.signal });
      if (await applyReply(text, model.replace(/:free$/, ''), tid)) session.current = [...messages, { role: 'assistant', content: text }];
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setRunError((err as Error)?.message || 'The AI request failed.');
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };
  /** "Auto": ask what kind of video it is first (one small request). */
  const guessType = async (): Promise<string | undefined> => {
    if (typeChoice && typeChoice !== 'auto') return typeId;
    if (guessed) return guessed;
    setSuccess('Working out what kind of video it is…');
    try {
      const { chat } = await import('@/services/openRouter');
      const { text } = await chat([{ role: 'user', content: buildTypeGuessPrompt(transcript) }]);
      const id = parseTypeGuess(text);
      if (id) { setGuessed(id); setSuccess(`Looks like ${findType(id)?.label ?? id}. Finding clips…`); return id; }
    } catch { /* fall back to the general instructions */ }
    setSuccess(null);
    return undefined;
  };
  const findAuto = async () => {
    const tid = await guessType();
    recordTaste((t) => { const k = tid ?? 'auto'; t.goals[k] = (t.goals[k] ?? 0) + 1; });
    if (parts.length) {
      // Send everything at once when the model can read it all (e.g. 1M-token models).
      const or = await import('@/services/openRouter');
      const list = await or.rankedFreeModels().catch(() => []);
      const id = await or.resolveModel();
      const ctx = list.find((m) => m.id === id)?.context ?? 0;
      if (ctx < usedWords * 1.6 + 6000) { void runParts(tid); return; }
    }
    void runAuto([{ role: 'user', content: buildPrompt('', tid) }], tid);
  };
  /** OpenRouter, long video: one request per part, then one combined list. */
  const runParts = async (tid = typeId) => {
    setError(null); setSuccess(null); setRunError(null); setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    partReplies.current = {};
    try {
      const { chat } = await import('@/services/openRouter');
      let model = '';
      for (let i = 0; i < parts.length; i++) {
        ctrl.signal.throwIfAborted();
        setSuccess(`Reading part ${i + 1} of ${parts.length}…`);
        const r = await chat([{ role: 'user', content: partPrompt(i, tid) }], { signal: ctrl.signal });
        model = r.model.replace(/:free$/, '');
        const parsed = sanitizeAndParseClipsJson(r.text);
        if (parsed.ok && Array.isArray(parsed.data)) partReplies.current[i] = parsed.data;
      }
      if (!(await loadParts(model, tid))) setError('No usable clips came back. Try again or pick another model.');
      session.current = null;
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setRunError((err as Error)?.message || 'The AI request failed.');
      if (Object.keys(partReplies.current).length) await loadParts(undefined, tid);
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };
  const retry = (feedback: string[]) => {
    const previous = clips.map((c) => ({ start: c.start_time, end: c.end_time, title: c.edits?.customTitle ?? c.title }));
    const fresh = buildPrompt(retryAsExtra(feedback, previous));
    if (auto) {
      void runAuto(session.current ? [...session.current, { role: 'user', content: buildRetryMessage(feedback) }] : [{ role: 'user', content: fresh }]);
    } else {
      setFollowUp({ sameChat: buildRetryMessage(feedback), fresh });
    }
  };
  const findTopics = async () => {
    setTopicsBusy(true); setTopicsError(null);
    try {
      const { chat } = await import('@/services/openRouter');
      const { text } = await chat([{ role: 'user', content: topicsPrompt }]);
      const list = parseTopics(text);
      if (!list.length) throw new Error('The model didn’t return a topic list. Try again.');
      setTopics(list); setPicked([]);
    } catch (err) { setTopicsError((err as Error)?.message || 'Couldn’t get topics.'); }
    finally { setTopicsBusy(false); }
  };
  const useTopicsReply = (text: string) => {
    const list = parseTopics(text);
    if (!list.length) { setTopicsError('That doesn’t look like a topic list. Paste the whole reply.'); return; }
    setTopicsError(null); setTopics(list); setPicked([]);
  };

  const copyPrompt = async () => {
    const text = inParts ? partPrompt(partIdx) : prompt;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for older browsers / insecure contexts.
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const loadClips = async () => {
    setError(null); setSuccess(null);
    setBusy(true);
    try {
      if (inParts) {
        const parsed = sanitizeAndParseClipsJson(pasted);
        if (!parsed.ok || !Array.isArray(parsed.data)) setError(parsed.error ?? 'The reply wasn’t valid clip JSON.');
        else {
          partReplies.current[partIdx] = parsed.data;
          await loadParts();
          setPasted('');
          // Move on to the next part that has no reply yet.
          const next = parts.findIndex((_, i) => !partReplies.current[i]);
          if (next >= 0) setPartIdx(next);
        }
      } else if (await applyReply(pasted)) recordTaste((t) => { t.goals[goal] = (t.goals[goal] ?? 0) + 1; });
    } catch (err) {
      setError((err as Error)?.message || 'Could not load clips.');
    }
    setBusy(false);
  };

  // Tell the page's Get clips button what it can do right now.
  const runRef = useRef<() => void>(() => {});
  runRef.current = auto && !manual ? () => void findAuto() : () => void loadClips();
  const finderMode: 'auto' | 'paste' = auto && !manual ? 'auto' : 'paste';
  const finderReady = !!srtId && !loadingTranscript && !!transcript && (finderMode === 'auto' || !!pasted.trim());
  useEffect(() => {
    if (!externalRun) return;
    useClipFinder.setState({ mode: finderMode, ready: finderReady, busy, run: () => runRef.current() });
  }, [externalRun, finderMode, finderReady, busy]);
  useEffect(() => () => { if (externalRun) useClipFinder.setState({ ready: false, busy: false }); }, [externalRun]);

  if (!srtId) {
    return (
      <p className="text-xs text-text-dim">Generate or upload a transcript in Step 2 first.</p>
    );
  }

  const tooLong = words > 14000;

  // Setup page: the same look as the clip choices above it (labels + chips), flat groups, no boxes in boxes.
  if (externalRun) {
    const keyMode = auto && !manual;
    const topicsOn = topicsWanted || picked.length > 0;
    const setTopicsOn = setTopicsWanted;
    const label = 'clip-choices-label';
    const group = 'grid gap-2.5 border-t border-white/[0.06] pt-6';
    const field = 'w-full rounded-[10px] border border-[#eceef21c] bg-[#eceef203] px-3 py-2.5 text-[13px] text-text placeholder:text-text-dim focus:border-accent focus:outline-none';
    const stepNo = 'grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 text-[11px] font-semibold tabular-nums text-text';
    return (
      <div className="grid gap-6">
        {/* What the AI should know: your own instructions and titles. */}
        <div className="grid gap-2.5">
          <div className="clip-choices-head">
            <label htmlFor="ai-extra" className={label}>Anything else for the AI <span className="font-normal text-text-dim">(optional)</span></label>
            <button type="button" onClick={() => setNaming((v) => !v)} disabled={!extra.trim()}
              className="flex items-center gap-1 text-xs text-text-muted hover:text-text disabled:opacity-40" title="Save these instructions to reuse on other videos">
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> Save
            </button>
          </div>
          <textarea id="ai-extra" value={extra} onChange={(e) => setExtra(e.target.value)} rows={2}
            placeholder="Example: skip the sponsor read, write the titles in Spanish" className={field + ' resize-y'} />
          {naming && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); savePrompt(); }}>
              <input autoFocus value={promptName} onChange={(e) => setPromptName(e.target.value)} placeholder="Name, e.g. My podcast" aria-label="Prompt name" className={field + ' min-w-0 flex-1 py-2'} />
              <button disabled={!promptName.trim()} className="clip-choice">Save</button>
            </form>
          )}
          {savedPrompts.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Your saved instructions">
              {savedPrompts.map((p) => (
                <span key={p.id} className="inline-flex items-center overflow-hidden rounded-full bg-white/[0.06] text-xs ring-1 ring-white/10">
                  <button type="button" onClick={() => setExtra(p.text)} title={p.text} className="py-1.5 pl-3 pr-1.5 text-text hover:text-accent">{p.name}</button>
                  <button type="button" onClick={() => removePrompt(p.id)} aria-label={`Delete saved instructions ${p.name}`} className="py-1.5 pl-1 pr-2 text-text-dim hover:text-error"><X className="h-3 w-3" /></button>
                </span>
              ))}
            </div>
          )}
          <div className="mt-1 flex items-center justify-between gap-4">
            <span className="min-w-0">
              <span className="block text-[13px] text-text">Write a title for each clip</span>
              <span className="block text-xs text-text-dim">Used as the clip name and the opening text.</span>
            </span>
            <Switch label="Write a title for each clip" on={wantTitles} onChange={setWantTitles} />
          </div>
          <div className="[&>div]:mt-1 [&>div]:bg-transparent [&>div]:p-0 [&>div]:ring-0">
            <TasteToggle note={taste} on={useTaste} onChange={setUseTaste} onForget={() => { clearTaste(); setTaste(''); }} />
          </div>
        </div>

        {/* How: one click with a free key, or copy and paste. */}
        <div className={group}>
          <span className={label}>How to find them</span>
          {/* A quiet two-way switch, like the other choices on this page. Copy and paste works for everyone; one click needs a free key. */}
          <div role="radiogroup" aria-label="How to find clips" className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1 ring-1 ring-white/[0.08] sm:max-w-[420px]">
            {([
              { on: !keyMode, icon: Copy, title: 'Copy and paste', pick: () => { setManual(true); setTopicsWanted(false); setPicked([]); } },
              { on: keyMode, icon: KeyRound, title: auto ? 'One click' : 'One click (free key)', pick: () => (auto ? setManual(false) : useSettingsStore.getState().openSettings('ai')) },
            ]).map((o) => (
              <button key={o.title} type="button" role="radio" aria-checked={o.on} onClick={o.pick}
                className={'inline-flex h-10 min-w-0 items-center justify-center gap-2 rounded-[9px] px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent '
                  + (o.on ? 'bg-white/[0.11] text-text shadow-[0_1px_2px_rgba(0,0,0,0.4)]' : 'text-text-muted hover:bg-white/[0.04] hover:text-text')}>
                <o.icon className={'h-4 w-4 shrink-0 ' + (o.on ? 'text-accent' : '')} aria-hidden="true" />
                <span className="truncate">{o.title}</span>
              </button>
            ))}
          </div>
          <p className="text-xs leading-5 text-text-dim">
            {keyMode ? 'A free AI model reads the transcript and picks the clips when you press Get clips.'
              : auto ? 'Copy one prompt into any chatbot, then paste its reply below.'
                : <>Copy one prompt into any chatbot, then paste its reply below. For one click instead, get a free key at{' '}
                  <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer noopener" className="text-text underline underline-offset-2">openrouter.ai</a> (no card) and paste it in{' '}
                  <button type="button" onClick={() => useSettingsStore.getState().openSettings('ai')} className="text-text underline underline-offset-2">Settings</button>.</>}
          </p>
        </div>

        {keyMode ? (
          <div className="grid gap-2">
            <span className={label}>AI model</span>
            <div className="flex flex-wrap items-center gap-3">
              <QuickModelPicker disabled={busy} />
              <button type="button" onClick={() => useSettingsStore.getState().openSettings('ai')} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Compare models</button>
              {busy && <button type="button" onClick={() => abortRef.current?.abort()} className="text-xs text-text-muted underline underline-offset-2">Stop</button>}
            </div>
            {busy && <p className="text-xs text-text-dim" aria-live="polite">Free models can take up to a minute on long videos.</p>}
            <div className="mt-3 flex items-center justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-[13px] text-text">Only search some topics</span>
                <span className="block text-xs text-text-dim">For long videos: list the topics first, tick the ones you want.</span>
              </span>
              <Switch label="Only search some topics" on={topicsOn} onChange={(v) => { setTopicsOn(v); if (!v) setPicked([]); }} />
            </div>
            {topicsOn && (
              <div className="rounded-xl border border-white/[0.07] p-3.5">
                <TopicsBody auto={keyMode} prompt={topicsPrompt} topics={topics} picked={picked} onPicked={setPicked}
                  onRun={() => void findTopics()} onPasted={useTopicsReply} busy={topicsBusy} error={topicsError} disabled={!transcript} />
              </div>
            )}
            {tooLong && !ranges.length && <p className="flex items-start gap-1.5 text-[13px] text-warning"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> Long transcript (~{words.toLocaleString()} words). Pick topics first, or choose a model that reads more.</p>}
            {runError && <p role="alert" className="flex items-start gap-1.5 text-[13px] text-error"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {runError}</p>}
            {error && <p className="flex items-start gap-1.5 text-[13px] text-error"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {error}</p>}
            {success && <p className="flex items-center gap-1 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" /> {success}</p>}
          </div>
        ) : (
          <div className="grid gap-5">
            <div className="grid gap-2.5">
              <span className={label + ' flex items-center gap-2'}><span className={stepNo}>1</span> Copy the prompt into a chatbot</span>
              {parts.length > 0 && (
                <div className="clip-choice-row" role="radiogroup" aria-label="Transcript part">
                  <button type="button" role="radio" aria-checked={partIdx === -1} onClick={() => setPartIdx(-1)}
                    className={'clip-choice' + (partIdx === -1 ? ' clip-choice--on' : '')}>
                    Full prompt · 0–{totalMin} min
                  </button>
                  {parts.map((p, i) => (
                    <button key={i} type="button" role="radio" aria-checked={partIdx === i} onClick={() => setPartIdx(i)}
                      className={'clip-choice' + (partIdx === i ? ' clip-choice--on' : '')}>
                      Part {i + 1} · {Math.floor(p.start / 60)}–{Math.ceil(p.end / 60)} min{partReplies.current[i] ? <Check className="ml-1 inline h-3 w-3" aria-label="done" /> : null}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void copyPrompt()} disabled={loadingTranscript || !transcript || !typeId}
                  className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-white px-4 text-[13px] font-semibold text-black hover:bg-white/90 disabled:opacity-50">
                  {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                  {loadingTranscript ? 'Preparing…' : copied ? 'Copied' : 'Copy prompt'}
                </button>
                {CHATBOTS.map((b) => (
                  <a key={b.name} href={b.url} target="_blank" rel="noopener noreferrer" className="clip-choice inline-flex items-center gap-1">
                    {b.name} <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
                  </a>
                ))}
              </div>
              {!typeId && <p className="text-[13px] text-warning">Pick what kind of video it is above (under Clipping) first: the prompt is written for that kind of video.</p>}
              <p className="text-xs leading-5 text-text-dim">
                {inParts ? `Long video: ${parts.length} parts. Copy each part, paste its reply, then the next. Or pick Full prompt for a chatbot that reads long text (Claude, Gemini). `
                  : parts.length ? 'Full prompt: the whole video at once. Best in chatbots that read long text (Claude, Gemini); free ones may cut it short, then use the parts. ' : ''}
                The prompt includes your transcript, so pasting it shares that text with the chatbot you pick.
              </p>
              {tooLong && <p className="flex items-start gap-1.5 text-[13px] text-warning"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> Long transcript (~{words.toLocaleString()} words). Some free chatbots cut it short; if the clips look thin, try another chatbot.</p>}
            </div>
            <div className="grid gap-2.5">
              <span className={label + ' flex items-center gap-2'}><span className={stepNo}>2</span> Paste the reply</span>
              <textarea aria-label="AI clip reply" value={pasted} onChange={(e) => { setPasted(e.target.value); setError(null); setSuccess(null); }} rows={4}
                placeholder="Paste the chatbot’s whole reply here. Extra text around it is fine."
                className={field + ' resize-y font-mono text-xs placeholder:font-sans placeholder:text-[13px]'} />
              {error && <p className="flex items-start gap-1.5 text-[13px] text-error"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {error}</p>}
              {success && <p className="flex items-center gap-1 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" /> {success}</p>}
            </div>
          </div>
        )}

        {clips.length > 0 && <div className="setup-retry"><RetryPanel clips={clips} auto={keyMode} busy={busy} followUp={followUp} onRun={retry} /></div>}
      </div>
    );
  }

  return (
    <div className={appearance === 'quick' ? 'quick-ai-flow' : 'w-full space-y-3'}>
      {/* ── How: one click with a free key, or copy and paste ───────── */}
      <div role="radiogroup" aria-label="How to find clips" className="grid gap-2 sm:grid-cols-2">
        <button type="button" role="radio" aria-checked={auto && !manual} onClick={() => (auto ? setManual(false) : useSettingsStore.getState().openSettings('ai'))}
          className={'rounded-xl p-3.5 text-left ring-1 transition-colors ' + (auto && !manual ? 'bg-accent/10 ring-accent/70' : 'bg-white/[0.03] ring-white/10 hover:ring-white/25')}>
          <span className="flex items-center gap-2 text-sm font-semibold text-text"><MousePointerClick className="h-4 w-4 text-accent" /> One click{!auto && <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-black">Recommended</span>}</span>
          <span className="mt-1 block text-xs leading-5 text-text-muted">{auto ? 'A free AI model reads the transcript and picks the clips. Nothing to copy.' : 'Add a free OpenRouter key once (2 minutes, no card) and clips are found with one button.'}</span>
          {!auto && <span className="mt-2 inline-block rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black">Add a free key</span>}
        </button>
        <button type="button" role="radio" aria-checked={!auto || manual} onClick={() => setManual(true)}
          className={'rounded-xl p-3.5 text-left ring-1 transition-colors ' + (!auto || manual ? 'bg-accent/10 ring-accent/70' : 'bg-white/[0.03] ring-white/10 hover:ring-white/25')}>
          <span className="flex items-center gap-2 text-sm font-semibold text-text"><Copy className="h-4 w-4 text-text-muted" /> Copy and paste</span>
          <span className="mt-1 block text-xs leading-5 text-text-muted">Copy one prompt into ChatGPT, Gemini, Claude or any free chatbot, then paste its reply back.</span>
        </button>
      </div>
      {!auto && (
        <details className="rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-xs text-text-muted ring-1 ring-white/[0.07]">
          <summary className="cursor-pointer text-text">How to get the free key</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 leading-5">
            <li>Sign up free at <a href="https://openrouter.ai" target="_blank" rel="noreferrer noopener" className="text-text underline underline-offset-2">openrouter.ai</a> (Google sign-in works; no card).</li>
            <li>Open <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer noopener" className="text-text underline underline-offset-2">Keys</a> and click Create key.</li>
            <li>Paste it in <button type="button" onClick={() => useSettingsStore.getState().openSettings('ai')} className="text-text underline underline-offset-2">Settings → AI chat</button>. It stays in this browser only.</li>
          </ol>
        </details>
      )}

      <OptionsBox>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="ai-extra" className="text-[13px] text-text-dim">Your own instructions (optional)</label>
          <button type="button" onClick={() => setNaming((v) => !v)} disabled={!extra.trim()}
            className="flex items-center gap-1 text-xs text-text-muted hover:text-text disabled:opacity-40" title="Save these instructions to reuse on other videos">
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> Save
          </button>
        </div>
        <textarea
          id="ai-extra"
          aria-label="Extra instructions"
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          rows={3}
          placeholder="e.g. Only clips about pricing. Always include the part about the lawsuit. Skip the sponsor read. Write titles in Spanish."
          className="w-full px-3 py-2 rounded-lg bg-black/30 border border-white/10 text-text text-sm focus:outline-none focus:border-white/30 resize-y placeholder:text-text-dim"
        />
        {naming && (
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); savePrompt(); }}>
            <input autoFocus value={promptName} onChange={(e) => setPromptName(e.target.value)} placeholder="Name, e.g. My podcast" aria-label="Prompt name"
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-[13px] text-text focus:border-white/30 focus:outline-none" />
            <button disabled={!promptName.trim()} className="rounded-lg bg-white px-3 text-xs font-semibold text-black disabled:opacity-40">Save prompt</button>
          </form>
        )}
        {savedPrompts.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Your saved prompts">
            {savedPrompts.map((p) => (
              <span key={p.id} className="inline-flex items-center overflow-hidden rounded-full bg-white/[0.06] text-xs ring-1 ring-white/10">
                <button type="button" onClick={() => setExtra(p.text)} title={p.text}
                  className="py-1.5 pl-3 pr-1.5 text-text hover:text-accent">{p.name}</button>
                <button type="button" onClick={() => removePrompt(p.id)} aria-label={`Delete saved prompt ${p.name}`}
                  className="py-1.5 pl-1 pr-2 text-text-dim hover:text-error"><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3">
          <NumField
            label="Clips" value={numClips} min={1} max={50}
            onChange={(v) => setNumClips(v)}
          />
          <NumField
            label="Min length" suffix="s" value={minLen} min={5} max={maxLen}
            onChange={(v) => setMinLen(Math.min(v, maxLen))}
          />
          <NumField
            label="Max length" suffix="s" value={maxLen} min={minLen} max={600}
            onChange={(v) => setMaxLen(Math.max(v, minLen))}
          />
          <label className="flex flex-col justify-center gap-1.5 px-3 py-2 rounded-lg bg-black/30 border border-white/10 cursor-pointer select-none">
            <span className="text-xs text-text-dim">Titles</span>
            <div className="flex items-center gap-2">
              <input type="checkbox" className="switch" checked={wantTitles} onChange={(e) => setWantTitles(e.target.checked)} />
              <span className="text-[12px] text-text">{wantTitles ? 'On' : 'Off'}</span>
            </div>
          </label>
        </div>
        <TasteToggle note={taste} on={useTaste} onChange={setUseTaste} onForget={() => { clearTaste(); setTaste(''); }} />

      <TopicsPicker auto={auto} prompt={topicsPrompt} topics={topics} picked={picked} onPicked={setPicked}
        onRun={() => void findTopics()} onPasted={useTopicsReply} busy={topicsBusy} error={topicsError} disabled={!transcript} />
      </OptionsBox>

      {auto && !manual && (
        <Step n={1} title={externalRun ? 'AI model' : 'Find clips'} subtitle={externalRun ? 'Runs on a free AI model with your key when you press Get clips.' : 'Runs on a free AI model with your key. Adjust the options above.'}>
          <div className="flex flex-wrap items-center gap-3">
            {!externalRun && <button onClick={() => void findAuto()} disabled={busy || loadingTranscript || !transcript}
              className="flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black shadow-soft hover:bg-accent-hover disabled:opacity-50">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              {busy ? 'Finding clips…' : clips.length ? 'Find clips again' : 'Find clips'}
            </button>}
            <QuickModelPicker disabled={busy} />
            {busy && <button type="button" onClick={() => abortRef.current?.abort()} className="text-xs text-text-muted underline underline-offset-2">Stop</button>}
          </div>
          <p className="mt-2 text-xs text-text-dim">
            Strengths and limits of each model:{' '}
            <button type="button" onClick={() => useSettingsStore.getState().openSettings('ai')} className="underline underline-offset-2 hover:text-text">compare models</button>
          </p>
          {busy && <p className="mt-2 text-xs text-text-dim" aria-live="polite">Free models can take up to a minute on long videos.</p>}
          {tooLong && !ranges.length && <p className="mt-2 flex items-start gap-1.5 text-[13px] text-warning"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> Long transcript (~{words.toLocaleString()} words). Pick topics first, or choose a model that reads more in Settings → AI chat.</p>}
          {runError && <p role="alert" className="mt-2 flex items-start gap-1.5 text-[13px] text-error"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {runError}</p>}
          {success && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" /> {success}</span>
              <button onClick={onContinue ?? (() => setActiveTab('edit'))} className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-sm font-medium text-text hover:bg-white/8">
                <ArrowRight className="h-3.5 w-3.5" /> {continueLabel}
              </button>
            </div>
          )}
          {error && <p className="mt-2 flex items-start gap-1.5 text-[13px] text-error"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {error}</p>}
        </Step>
      )}

      {(!auto || manual) && <>
      {/* ── Step 2 · Get the JSON ──────────────────────────────────── */}
      <Step n={1} title="Copy the prompt into a chatbot" subtitle={inParts ? `Long video: ${parts.length} parts. Copy each part, paste its reply in step 3, then the next. Or pick Full prompt.` : parts.length ? 'Full prompt: the whole video at once, for chatbots that read long text (Claude, Gemini).' : 'Copy the prompt, paste it into any of these.'}>
        {parts.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Transcript part">
            <button type="button" role="radio" aria-checked={partIdx === -1} onClick={() => setPartIdx(-1)}
              className={'rounded-lg px-2.5 py-1.5 text-xs ring-1 ' + (partIdx === -1 ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text')}>
              Full prompt <span className="opacity-70">0–{totalMin} min</span>
            </button>
            {parts.map((p, i) => (
              <button key={i} type="button" role="radio" aria-checked={partIdx === i} onClick={() => setPartIdx(i)}
                className={'rounded-lg px-2.5 py-1.5 text-xs ring-1 ' + (partIdx === i ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text')}>
                Part {i + 1} <span className="opacity-70">{Math.floor(p.start / 60)}–{Math.ceil(p.end / 60)} min</span>{partReplies.current[i] ? ' ✓' : ''}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <button
            onClick={() => void copyPrompt()}
            disabled={loadingTranscript || !transcript || !typeId}
            className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black hover:bg-accent-hover text-sm font-semibold disabled:opacity-50 shadow-soft shrink-0"
          >
            {copied ? <Check className="w-4 h-4 text-success" /> : <Copy className="w-4 h-4" />}
            {loadingTranscript ? 'Preparing…' : copied ? 'Copied!' : 'Copy Prompt'}
          </button>
          <div className="flex flex-wrap items-center gap-1.5">
            {CHATBOTS.map((b) => (
              <a
                key={b.name}
                href={b.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/10 text-text-muted hover:text-text hover:bg-white/8 text-xs font-medium"
              >
                {b.name} <ExternalLink className="w-2.5 h-2.5 opacity-70" />
              </a>
            ))}
          </div>
        </div>
        {tooLong && (
          <p className="flex items-start gap-1.5 text-[13px] text-warning mt-2.5">
            <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
            Long transcript (~{words.toLocaleString()} words). Some free chatbots truncate — if results look thin, run it in two halves.
          </p>
        )}
      </Step>

      {/* ── Step 3 · Load ──────────────────────────────────────────── */}
      <Step n={2} title="Paste the reply" subtitle={externalRun ? 'Then press Get clips. Code fences or extra text are fine; they’re cleaned automatically.' : 'Code fences or extra text are fine — they’re cleaned automatically.'}>
        <textarea
          aria-label="AI clip reply"
          value={pasted}
          onChange={(e) => { setPasted(e.target.value); setError(null); setSuccess(null); }}
          rows={4}
          placeholder="Paste the JSON the chatbot gave you here…"
          className="w-full px-3 py-2 rounded-lg bg-black/30 border border-white/10 text-text text-xs font-mono focus:outline-none focus:border-white/30 resize-y placeholder:text-text-dim placeholder:font-sans"
        />
        <div className="flex items-center gap-2 flex-wrap mt-2.5">
          {!externalRun && <button
            onClick={loadClips}
            disabled={busy || !pasted.trim()}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black hover:bg-accent-hover text-sm font-semibold disabled:opacity-50 shadow-soft"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardPaste className="w-4 h-4" />}
            {busy ? 'Loading…' : 'Load Clips'}
          </button>}
          {success && (
            <button
              onClick={onContinue ?? (() => setActiveTab('edit'))}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl glass-subtle border border-white/10 text-text hover:bg-white/8 text-sm font-medium"
            >
              {appearance === 'quick' ? <ArrowRight className="w-3.5 h-3.5" /> : <Film className="w-3.5 h-3.5" />} {continueLabel}
            </button>
          )}
          {success && (
            <span className="flex items-center gap-1 text-xs text-success font-medium">
              <Check className="w-3.5 h-3.5" /> {success}
            </span>
          )}
        </div>
        {error && (
          <p className="flex items-start gap-1.5 text-[13px] text-error mt-2">
            <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" /> {error}
          </p>
        )}
      </Step>
      </>}

      {/* ── Step 1 · Customize ─────────────────────────────────────── */}

      {clips.length > 0 && <RetryPanel clips={clips} auto={auto && !manual} busy={busy} followUp={followUp} onRun={retry} />}
    </div>
  );
}

/** Everything you can tune, always in view. */
function OptionsBox({ children }: { children: React.ReactNode }) {
  return (
    <section aria-label="Options" className="rounded-xl bg-white/[0.03] ring-1 ring-white/8">
      <p className="px-3.5 pt-3 text-sm font-medium text-text">Options</p>
      <div className="space-y-3 px-3.5 pb-3.5 pt-2">{children}</div>
    </section>
  );
}

/** A clean numbered step card used in the AI clips flow. */
function Step({
  n, title, subtitle, children,
}: { n: number; title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="ai-clip-step rounded-xl bg-white/[0.03] border border-white/8 p-3.5">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-6 h-6 rounded-full bg-white text-black text-[12px] font-bold flex items-center justify-center shrink-0 shadow-soft">
          {n}
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-text leading-tight">{title}</p>
          {subtitle && <p className="text-[13px] text-text-dim leading-tight">{subtitle}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

/** A compact labeled number field with custom +/- steppers (so it reads
 *  cleanly on the dark theme instead of the cramped native spinner). */
function NumField({
  label, value, min, max, suffix, onChange,
}: {
  label: string; value: number; min: number; max: number;
  suffix?: string; onChange: (v: number) => void;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  return (
    <div className="flex flex-col gap-1 px-3 py-2 rounded-lg bg-black/30 border border-white/10 focus-within:border-white/30">
      <span className="text-xs text-text-dim">{label}</span>
      <div className="flex items-center gap-1">
        <input
          type="number" min={min} max={max} value={value}
          onChange={(e) => onChange(clamp(Number(e.target.value) || min))}
          className="w-full min-w-0 bg-transparent text-text text-sm font-semibold focus:outline-none
                     [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        {suffix && <span className="text-[13px] text-text-muted shrink-0">{suffix}</span>}
        <div className="flex flex-col -my-0.5 shrink-0">
          <button
            type="button" tabIndex={-1} aria-label={`Increase ${label}`}
            onClick={() => onChange(clamp(value + 1))}
            className="h-3.5 w-5 flex items-center justify-center rounded-sm text-text-dim hover:text-text hover:bg-white/10"
          >
            <ChevronUp className="w-3 h-3" />
          </button>
          <button
            type="button" tabIndex={-1} aria-label={`Decrease ${label}`}
            onClick={() => onChange(clamp(value - 1))}
            className="h-3.5 w-5 flex items-center justify-center rounded-sm text-text-dim hover:text-text hover:bg-white/10"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
