import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Search } from 'lucide-react';
import { goTo, type Where } from '@/lib/navigate';
import { useProxyStore } from '@/services/previewProxy';
import { cn } from '@/lib/cn';
import { LibraryManager } from '@/components/broll/BrollLibrary';

interface Entry { label: string; where: string; keys: string; go: Where | 'library' | 'preview' }

/** Every place a setting lives, in plain words people search for. */
const ENTRIES: Entry[] = [
  { label: 'Add a video', where: 'Import', keys: 'upload file youtube link import source recording', go: { tab: 'import' } },
  { label: 'Find clips with AI', where: 'Import', keys: 'clips ai find moments highlights model openrouter', go: { tab: 'import' } },
  { label: 'Transcript and cutting words', where: 'Edit → Transcript', keys: 'transcript words cut delete text descript', go: { tab: 'edit', tool: 'transcript' } },
  { label: 'Remove silences and filler words', where: 'Edit → Cleanup', keys: 'silence pause um uh filler cleanup cut gaps', go: { tab: 'edit', tool: 'cleanup' } },
  { label: 'Clip title text', where: 'Edit → Text', keys: 'title headline hook text rename', go: { tab: 'edit', tool: 'text' } },
  { label: 'Text on screen at a moment', where: 'Edit → Text', keys: 'text overlay sticker label callout', go: { tab: 'edit', tool: 'text' } },
  { label: 'Voice-over', where: 'Edit → Sounds', keys: 'voice over narration record tts', go: { tab: 'edit', tool: 'sounds' } },
  { label: 'Layout of this clip', where: 'Edit → Layout', keys: 'layout split screen two speakers pip gameplay crop framing', go: { tab: 'edit', tool: 'layout' } },
  { label: 'B-roll', where: 'Edit → B-roll', keys: 'broll b-roll stock footage cutaway images video overlay', go: { tab: 'edit', tool: 'broll' } },
  { label: 'Sound effects', where: 'Edit → Sounds', keys: 'sfx sound effects whoosh pop hit', go: { tab: 'edit', tool: 'sounds' } },
  { label: 'Your library (photos, videos, sounds, music)', where: 'Library', keys: 'library assets folder personal own files music sfx photos', go: 'library' },
  { label: 'Preview quality (smooth or full)', where: 'Edit', keys: 'preview quality smooth lag stutter proxy low quality fast', go: 'preview' },
  { label: 'Templates', where: 'Templates', keys: 'template look style preset', go: { tab: 'style', studio: 'templates' } },
  { label: 'Caption style', where: 'Templates → Captions', keys: 'captions subtitles style look karaoke', go: { tab: 'style', studio: 'captions' } },
  { label: 'Caption font and size', where: 'Templates → Captions → Text', keys: 'caption font size colour color case', go: { tab: 'style', studio: 'captions', section: 'Text' } },
  { label: 'Caption animation', where: 'Templates → Captions → Animation', keys: 'caption animation pop karaoke word by word entrance', go: { tab: 'style', studio: 'captions', section: 'Animation' } },
  { label: 'Caption position', where: 'Templates → Captions → Position', keys: 'caption position height move', go: { tab: 'style', studio: 'captions', section: 'Position' } },
  { label: 'Caption effects (glow, gradient)', where: 'Templates → Captions → Effects', keys: 'caption glow gradient outline effects', go: { tab: 'style', studio: 'captions', section: 'Effects' } },
  { label: 'Caption background box', where: 'Templates → Captions → Background', keys: 'caption background box highlight', go: { tab: 'style', studio: 'captions', section: 'Background' } },
  { label: 'Title layout (stickers, marker, kicker…)', where: 'Templates → Title → Layout', keys: 'title layout sticker marker kicker frame sidebar stacked', go: { tab: 'style', studio: 'title', section: '1. Layout' } },
  { label: 'Title font and colours', where: 'Templates → Title → Text', keys: 'title font colour color size bold', go: { tab: 'style', studio: 'title', section: '3. Fine-tune' } },
  { label: 'Two-line headline', where: 'Templates → Title', keys: 'two line headline second line red', go: { tab: 'style', studio: 'title', section: 'Two-line headline' } },
  { label: 'Title position', where: 'Templates → Title → Position', keys: 'title position move top', go: { tab: 'style', studio: 'title', section: 'Position' } },
  { label: 'Title background and shadow', where: 'Templates → Title', keys: 'title background box shadow', go: { tab: 'style', studio: 'title', section: 'Background' } },
  { label: 'Layout for every clip', where: 'Templates → Layout', keys: 'layout full frame boxed post stacked gameplay', go: { tab: 'style', studio: 'layout', section: 'Layout' } },
  { label: 'Shape (9:16, 1:1, 16:9)', where: 'Templates → Layout → Shape', keys: 'aspect ratio shape vertical square horizontal format size', go: { tab: 'style', studio: 'layout', section: 'Shape' } },
  { label: 'Opening card (hook)', where: 'Templates → Layout', keys: 'opening card hook intro grow', go: { tab: 'style', studio: 'layout', section: 'Opening card' } },
  { label: 'Camera: punch-ins and zooms', where: 'Templates → Layout → Camera', keys: 'camera zoom punch in push face follow reaction', go: { tab: 'style', studio: 'layout', section: 'Camera' } },
  { label: 'B-roll style (transitions, amount)', where: 'Templates → Layout', keys: 'broll transition density colour grade ink whip', go: { tab: 'style', studio: 'layout', section: 'B-roll style' } },
  { label: 'Music bed and loudness', where: 'Templates → Layout → Sound', keys: 'music bed loudness duck volume sound whoosh cuts', go: { tab: 'style', studio: 'layout', section: 'Sound' } },
  { label: 'Filters', where: 'Templates → Colour', keys: 'filter colour color grade cinematic vintage black white noir', go: { tab: 'style', studio: 'color', section: 'Filters' } },
  { label: 'Brightness, contrast, saturation', where: 'Templates → Colour → Adjust', keys: 'brightness contrast saturation warmth tint fade vignette exposure', go: { tab: 'style', studio: 'color', section: 'Adjust' } },
  { label: 'Logo', where: 'Templates → Brand', keys: 'logo watermark image brand', go: { tab: 'style', studio: 'brand', section: 'Logo' } },
  { label: 'Text anywhere on the video (handle, episode…)', where: 'Templates → Brand', keys: 'text label handle watermark episode name', go: { tab: 'style', studio: 'brand' } },
  { label: 'Your own music', where: 'Templates → Brand', keys: 'music song track background audio', go: { tab: 'style', studio: 'brand', section: 'Background music' } },
  { label: 'Fonts', where: 'Templates → Brand', keys: 'fonts upload custom typeface', go: { tab: 'style', studio: 'brand', section: 'Fonts' } },
  { label: 'Export clips', where: 'Export', keys: 'export download render save mp4 quality resolution 4k 1080', go: { tab: 'process' } },
  { label: 'Free stock footage keys', where: 'Settings', keys: 'pexels pixabay key stock api', go: { settings: 'footage' } },
  { label: 'AI model and key', where: 'Settings', keys: 'openrouter ai key model chat', go: { settings: 'ai' } },
  { label: 'Face detection and other AI models', where: 'Settings', keys: 'face model download whisper offline', go: { settings: 'models' } },
  { label: 'Transcription', where: 'Settings', keys: 'transcribe assemblyai whisper speech', go: { settings: 'transcription' } },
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
  const [lib, setLib] = useState(false);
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
    if (e.go === 'library') { setLib(true); return; }
    if (e.go === 'preview') { goTo({ tab: 'edit' }); const st = useProxyStore.getState(); st.setQuality(st.quality === 'smooth' ? 'full' : 'smooth'); return; }
    goTo(e.go);
  };
  return <>
    <LibraryManager open={lib} onClose={() => setLib(false)} />
    {open && createPortal(
      <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 p-3 pt-[12vh] backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
        <div role="dialog" aria-modal="true" aria-label="Search settings" className="w-full max-w-[560px] overflow-hidden rounded-2xl bg-panel shadow-2xl ring-1 ring-white/10">
          <label className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-3">
            <Search className="h-4 w-4 text-text-dim" aria-hidden="true" />
            <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} placeholder="Search settings: vignette, captions font, music…" aria-label="Search settings"
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(list.length - 1, v + 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(0, v - 1)); }
                else if (e.key === 'Enter' && list[i]) run(list[i]);
                else if (e.key === 'Escape') setOpen(false);
              }}
              className="min-w-0 flex-1 bg-transparent text-sm text-text outline-none placeholder:text-text-dim" />
            <kbd className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-text-dim">Esc</kbd>
          </label>
          <ul role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-1.5">
            {list.map((e, k) => (
              <li key={e.label} role="option" aria-selected={k === i}>
                <button type="button" onMouseEnter={() => setI(k)} onClick={() => run(e)}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left', k === i ? 'bg-white/[0.07]' : '')}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-text">{e.label}</span>
                    <span className="block truncate text-[11px] text-text-dim">{e.where}</span>
                  </span>
                  {k === i && <CornerDownLeft className="h-3.5 w-3.5 text-text-dim" />}
                </button>
              </li>
            ))}
            {!list.length && <li className="px-3 py-6 text-center text-sm text-text-dim">Nothing called “{q}”. Try another word.</li>}
          </ul>
        </div>
      </div>, document.body)}
  </>;
}
