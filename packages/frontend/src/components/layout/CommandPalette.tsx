import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Search, House, FolderOpen, Film, Scissors, Images, Palette, Cpu, KeyRound, Download, Settings, type LucideIcon } from 'lucide-react';
import { goTo, type Where } from '@/lib/navigate';
import { useProxyStore } from '@/services/previewProxy';
import { cn } from '@/lib/cn';

interface Entry { label: string; where: string; keys: string; go: Where | 'preview' }

/** Every place a setting lives, in plain words people search for. */
const ENTRIES: Entry[] = [
  { label: 'Home (upload video or paste link)', where: 'Home', keys: 'home upload file youtube link start new', go: { tab: 'home' } },
  { label: 'All projects', where: 'Projects', keys: 'projects list recent cards open delete', go: { tab: 'projects' } },
  { label: 'Project setup and clips', where: 'Project', keys: 'clips ai find moments highlights setup transcribe range', go: { tab: 'import' } },
  { label: 'Transcript and cutting words', where: 'Edit → Transcript', keys: 'transcript words cut delete text descript', go: { tab: 'edit', tool: 'transcript' } },
  { label: 'Remove silences and filler words', where: 'Edit → Cleanup', keys: 'silence pause um uh filler cleanup cut gaps', go: { tab: 'edit', tool: 'cleanup' } },
  { label: 'Clip title text', where: 'Edit → Text', keys: 'title headline text rename', go: { tab: 'edit', tool: 'text' } },
  { label: 'Text on screen at a moment', where: 'Edit → Text', keys: 'text overlay sticker label callout duration time', go: { tab: 'edit', tool: 'text' } },
  { label: 'Voice-over', where: 'Edit → Sounds', keys: 'voice over narration record tts', go: { tab: 'edit', tool: 'sounds' } },
  { label: 'Layout of this clip', where: 'Edit → Layout', keys: 'layout split screen two speakers pip gameplay crop framing', go: { tab: 'edit', tool: 'layout' } },
  { label: 'B-roll', where: 'Edit → B-roll', keys: 'broll b-roll stock footage cutaway images video overlay', go: { tab: 'edit', tool: 'broll' } },
  { label: 'Sound effects', where: 'Edit → Sounds', keys: 'sfx sound effects whoosh pop hit', go: { tab: 'edit', tool: 'sounds' } },
  { label: 'Your library (photos, videos, sounds, music)', where: 'Library', keys: 'library assets folder personal own files music sfx photos', go: { tab: 'library' } },
  { label: 'Preview quality (smooth or full)', where: 'Edit', keys: 'preview quality smooth lag stutter proxy low quality fast', go: 'preview' },
  { label: 'Brand kits (premade and yours)', where: 'Brand kit', keys: 'brand kit template look style preset', go: { tab: 'style', studio: 'templates' } },
  { label: 'Caption style', where: 'Brand kit → Captions', keys: 'captions subtitles style look karaoke', go: { tab: 'style', studio: 'captions' } },
  { label: 'Caption font and size', where: 'Brand kit → Captions → Text', keys: 'caption font size colour color case', go: { tab: 'style', studio: 'captions', section: 'Text' } },
  { label: 'Caption animation', where: 'Brand kit → Captions → Animation', keys: 'caption animation pop karaoke word by word entrance', go: { tab: 'style', studio: 'captions', section: 'Animation' } },
  { label: 'Caption position', where: 'Brand kit → Captions → Position', keys: 'caption position height move', go: { tab: 'style', studio: 'captions', section: 'Position' } },
  { label: 'Caption effects (glow, gradient)', where: 'Brand kit → Captions → Effects', keys: 'caption glow gradient outline effects', go: { tab: 'style', studio: 'captions', section: 'Effects' } },
  { label: 'Caption background box', where: 'Brand kit → Captions → Background', keys: 'caption background box highlight', go: { tab: 'style', studio: 'captions', section: 'Background' } },
  { label: 'Title layout (stickers, marker, kicker…)', where: 'Brand kit → Text', keys: 'title layout shape sticker marker kicker frame sidebar stacked ready made looks', go: { tab: 'style', studio: 'title', section: 'Shape' } },
  { label: 'Title font and colours', where: 'Brand kit → Text', keys: 'title font colour color size bold', go: { tab: 'style', studio: 'title', section: 'Font and colours' } },
  { label: 'Two-line headline', where: 'Brand kit → Text', keys: 'two line headline second line red', go: { tab: 'style', studio: 'title', section: 'Two-line headline' } },
  { label: 'Layout (full frame, framed, post, stacked)', where: 'Brand kit → Layout', keys: 'layout full frame boxed post stacked gameplay background', go: { tab: 'style', studio: 'layout', section: 'Layout' } },
  { label: 'Size (9:16, 1:1, 4:5, 16:9)', where: 'Brand kit → Layout', keys: 'aspect ratio shape vertical square horizontal format size', go: { tab: 'style', studio: 'layout', section: 'Size' } },
  { label: 'Layouts for more people or a screen share', where: 'Brand kit → Layout', keys: 'auto layout split two people screen share gameplay divider floating box host', go: { tab: 'style', studio: 'layout', section: 'When more people or a screen appear' } },
  { label: 'Opening card that grows to full screen', where: 'Brand kit → Layout', keys: 'opening card hook card grow zoom start intro podcast shorts', go: { tab: 'style', studio: 'layout', section: 'Opening card' } },
  { label: 'Intro and outro cards', where: 'Brand kit → Intro & Outro', keys: 'intro outro end card opening title', go: { tab: 'style', studio: 'intro' } },
  { label: 'Automatic edits (hook, zoom, B-roll, sounds…)', where: 'Brand kit → Auto edits', keys: 'auto hook narrative join parts camera follow speaker zoom punch in push reaction broll crop frame fade sound effects loudness speech cleanup censor emoji keyword translate', go: { tab: 'style', studio: 'auto' } },
  { label: 'How B-roll looks (effects, split screen)', where: 'Brand kit → B-roll', keys: 'broll b-roll transition effect split screen colour grade sources', go: { tab: 'style', studio: 'broll' } },
  { label: 'Filters and colour adjustments', where: 'Brand kit → Color & Filters', keys: 'filter colour color grade cinematic vintage black white noir brightness contrast saturation', go: { tab: 'style', studio: 'color', section: 'Filter' } },
  { label: 'Logo and text on every clip', where: 'Brand kit → Logo', keys: 'logo image brand text label handle episode name', go: { tab: 'style', studio: 'brand', section: 'Logo' } },
  { label: 'Background music and sound', where: 'Brand kit → Music & Sound', keys: 'music song track background audio bgm loudness duck volume sound whoosh', go: { tab: 'style', studio: 'sound' } },
  { label: 'Custom fonts', where: 'Brand kit → Fonts', keys: 'fonts upload custom typeface', go: { tab: 'style', studio: 'fonts' } },
  { label: 'Local AI models and hardware profiles', where: 'Models', keys: 'models ai local whisper english fast accurate hardware profile face download', go: { tab: 'models' } },
  { label: 'API keys (OpenRouter, AssemblyAI, Pexels, Pixabay)', where: 'API keys', keys: 'api keys openrouter assemblyai pexels pixabay stock key', go: { tab: 'keys' } },
  { label: 'Export clips', where: 'Export', keys: 'export download render save mp4 quality resolution 4k 1080', go: { tab: 'process' } },
  { label: 'Storage and free space', where: 'Settings', keys: 'storage space delete disk full', go: { settings: 'storage' } },
];

function score(e: Entry, q: string): number {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const hay = `${e.label} ${e.where} ${e.keys}`.toLowerCase();
  let s = 0;
  for (const w of words) { if (!hay.includes(w)) return 0; s += e.label.toLowerCase().includes(w) ? 3 : 1; }
  return s;
}

/** Search every setting (Ctrl+K). */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); }
    };
    const ev = () => setOpen(true);
    window.addEventListener('keydown', key);
    window.addEventListener('openclip:search', ev);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('openclip:search', ev); };
  }, []);
  useEffect(() => { if (open) { setQ(''); setI(0); window.setTimeout(() => input.current?.focus(), 0); } }, [open]);
  const list = useMemo(() => ENTRIES.map((e) => ({ e, s: score(e, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.e), [q]);
  const run = (e: Entry) => {
    setOpen(false);
    if (e.go === 'preview') { goTo({ tab: 'edit' }); const st = useProxyStore.getState(); st.setQuality(st.quality === 'smooth' ? 'full' : 'smooth'); return; }
    goTo(e.go);
  };
  // Results grouped by area, in the order the areas first appear; the
  // keyboard moves through them as one list.
  const groups: Array<{ area: string; items: Array<{ e: Entry; k: number }> }> = [];
  list.forEach((e, k) => {
    const area = areaOf(e);
    let g = groups.find((x) => x.area === area);
    if (!g) { g = { area, items: [] }; groups.push(g); }
    g.items.push({ e, k });
  });
  const order = groups.flatMap((g) => g.items.map((x) => x.e));
  const sel = order[i];
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [i]);

  return open ? createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/65 p-3 pt-[12vh]" onPointerDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div role="dialog" aria-modal="true" aria-label="Search settings" className="flex max-h-[72vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-panel shadow-[0_24px_70px_rgba(0,0,0,0.55)]">
        <label className="flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.07] px-4">
          <Search className="h-[18px] w-[18px] text-text-dim" aria-hidden="true" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Search settings, like caption font or music" aria-label="Search settings"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(order.length - 1, v + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(0, v - 1)); }
              else if (e.key === 'Enter' && sel) run(sel);
              else if (e.key === 'Escape') setOpen(false);
            }}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-text caret-accent outline-none placeholder:text-text-dim focus:outline-none focus-visible:outline-none" />
          <button type="button" onClick={() => setOpen(false)} className="rounded-md px-1.5 py-0.5 text-[11px] text-text-dim ring-1 ring-white/10 hover:text-text">Esc</button>
        </label>
        <div ref={listRef} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {groups.map((g) => {
            const Icon = AREA_ICON[g.area] ?? Settings;
            return (
              <div key={g.area} role="group" aria-label={g.area}>
                <p className="px-3 pb-1 pt-3 text-xs text-text-dim">{g.area}</p>
                {g.items.map(({ e }) => {
                  const k = order.indexOf(e);
                  const on = k === i;
                  const detail = detailOf(e);
                  return (
                    <button key={e.label} type="button" role="option" aria-selected={on} onMouseMove={() => setI(k)} onClick={() => run(e)}
                      className={cn('flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left', on ? 'bg-white/[0.07]' : '')}>
                      <Icon className={cn('h-4 w-4 shrink-0', on ? 'text-accent' : 'text-text-dim')} strokeWidth={1.9} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-sm text-text">{e.label}</span>
                      {detail && <span className="hidden shrink-0 text-xs text-text-dim sm:inline">{detail}</span>}
                      <CornerDownLeft className={cn('h-3.5 w-3.5 shrink-0 text-text-dim', on ? 'opacity-100' : 'opacity-0')} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            );
          })}
          {!order.length && <p className="px-3 py-10 text-center text-sm text-text-muted">Nothing matches “{q}”. Try another word, like captions, music or logo.</p>}
        </div>
        <div className="hidden shrink-0 items-center gap-4 border-t border-white/[0.07] px-4 py-2.5 text-xs text-text-dim sm:flex">
          <span className="flex items-center gap-1.5"><kbd className="rounded px-1 ring-1 ring-white/10">↑</kbd><kbd className="rounded px-1 ring-1 ring-white/10">↓</kbd> to move</span>
          <span className="flex items-center gap-1.5"><kbd className="rounded px-1 ring-1 ring-white/10">Enter</kbd> to open</span>
          <span className="ml-auto">Ctrl K opens this anywhere</span>
        </div>
      </div>
    </div>, document.body) : null;
}

const AREA_ICON: Record<string, LucideIcon> = {
  Home: House, Projects: FolderOpen, Project: Film, Edit: Scissors, Library: Images, 'Brand kit': Palette, Models: Cpu, 'API keys': KeyRound, Export: Download, Settings,
};
/** "Brand kit → Captions → Text" → area "Brand kit"; detail "Captions, Text". */
function areaOf(e: Entry): string { return e.where.split(' → ')[0]; }
function detailOf(e: Entry): string { return e.where.split(' → ').slice(1).join(', '); }
