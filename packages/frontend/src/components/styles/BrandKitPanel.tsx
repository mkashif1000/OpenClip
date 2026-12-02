import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import type { Template } from '@/types';
import type { BrandKit, BrandKitSummary } from '@/services/brandKit';

/**
 * Share a look with a team without accounts: export everything that makes up
 * the look into one file, and import a teammate's file. Importing adds
 * templates (never overwrites) and asks before replacing the current style.
 */
export function BrandKitPanel({ existing, onImported }: { existing: Template[]; onImported: (added: Template[]) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ kit: BrandKit; summary: BrandKitSummary } | null>(null);
  const [replaceLook, setReplaceLook] = useState(true);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const exportKit = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const mod = await import('@/services/brandKit');
      const kit = await mod.buildBrandKit(name);
      mod.downloadBrandKit(kit);
      setMessage({ tone: 'ok', text: `Saved "${kit.name}" with ${kit.templates.length} saved templates${kit.logo ? ' and your logo' : ''}. Send the file to your team.` });
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || 'The brand kit couldn’t be saved.' });
    } finally { setBusy(false); }
  };

  const pickFile = async (file: File) => {
    setMessage(null);
    try {
      const mod = await import('@/services/brandKit');
      const kit = mod.parseBrandKit(await file.text());
      setPending({ kit, summary: mod.summarizeBrandKit(kit, existing.map((t) => t.name)) });
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message });
    }
  };

  const confirmImport = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const mod = await import('@/services/brandKit');
      const added = await mod.applyBrandKit(pending.kit, { replaceLook });
      onImported(added);
      setMessage({ tone: 'ok', text: `Imported "${pending.kit.name}": ${added.length} templates added${replaceLook ? ', style updated' : ''}.` });
      setPending(null);
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || 'The brand kit couldn’t be imported.' });
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="brand-kit-heading" className="@container">
      <h4 id="brand-kit-heading" className="text-[13px] font-semibold text-text">Share your brand kits</h4>
      <p className="mt-0.5 text-xs leading-5 text-text-dim">Save your kits, caption and title style and logo as one file, so a teammate’s clips can match yours.</p>

      <div className="mt-4 grid grid-cols-1 gap-4 @lg:grid-cols-2">
        <div>
          <label htmlFor="brand-kit-name" className="text-xs text-text-muted">File name</label>
          <div className="mt-1 flex gap-2">
            <input id="brand-kit-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Daily Discipline"
              className="h-9 min-w-0 flex-1 rounded-lg bg-input px-3 text-[13px] text-text caret-accent outline-none ring-1 ring-white/[0.1] focus:ring-white/30" />
            <button type="button" onClick={() => void exportKit()} disabled={busy}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-50">
              <Download className="h-3.5 w-3.5" /> Download file
            </button>
          </div>
        </div>
        <div>
          <span className="text-xs text-text-muted">Use a teammate’s file</span>
          <div className="mt-1">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-50 @lg:w-auto">
              <Upload className="h-3.5 w-3.5" /> Open a kit file
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pickFile(f); }} />
          </div>
        </div>
      </div>

      {pending && (
        <div className="mt-4 rounded-xl border border-white/[0.08] p-4" role="dialog" aria-label="Import brand kit">
          <p className="text-sm font-medium text-text">Import “{pending.kit.name}”?</p>
          <ul className="mt-2 space-y-1 text-[13px] text-text-muted">
            <li>{pending.summary.templates} brand kits will be added{pending.summary.clashes.length ? ` (${pending.summary.clashes.length} with names you already use get “(${pending.kit.name})” added)` : ''}.</li>
            {pending.summary.tweaks > 0 && <li>{pending.summary.tweaks} changes to premade kits</li>}
            {pending.summary.hasStyle && <li>Caption and title style</li>}
            {pending.summary.hasLogo && <li>Logo</li>}
          </ul>
          <label className="mt-3 flex items-start gap-2 text-[13px] text-text">
            <input type="checkbox" checked={replaceLook} onChange={(e) => setReplaceLook(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
            <span>Also replace my caption and title style, premade kit changes and logo</span>
          </label>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void confirmImport()} disabled={busy}
              className="h-9 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-[#1a1408] hover:bg-accent-hover disabled:opacity-50">Add these kits</button>
            <button type="button" onClick={() => setPending(null)} className="rounded-lg px-3 py-2 text-[13px] text-text-muted hover:text-text">Cancel</button>
          </div>
        </div>
      )}
      {message && <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'mt-3 text-[13px] text-error' : 'mt-3 text-[13px] text-success'}>{message.text}</p>}
    </section>
  );
}
