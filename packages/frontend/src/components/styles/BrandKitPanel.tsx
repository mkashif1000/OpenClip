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
    <section aria-labelledby="brand-kit-heading" className="@container rounded-2xl glass p-4">
      <h3 id="brand-kit-heading" className="text-[15px] font-semibold text-text">Brand kit</h3>
      <p className="mt-1 text-[13px] text-text-dim">One file with your saved templates, template tweaks, caption and title style, and logo. Share it so your team’s clips match.</p>

      <div className="mt-4 grid grid-cols-1 gap-4 @lg:grid-cols-2">
        <div>
          <label htmlFor="brand-kit-name" className="text-xs font-medium text-text-muted">Kit name</label>
          <div className="mt-1 flex gap-2">
            <input id="brand-kit-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Daily Discipline"
              className="min-w-0 flex-1 rounded-lg border border-border-light bg-input px-3 py-2 text-[13px] text-text focus:border-accent focus:outline-none" />
            <button type="button" onClick={() => void exportKit()} disabled={busy}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-white px-3 py-2 text-[13px] font-semibold text-black disabled:opacity-50">
              <Download className="h-3.5 w-3.5" /> Save kit
            </button>
          </div>
        </div>
        <div>
          <span className="text-xs font-medium text-text-muted">Use a teammate’s kit</span>
          <div className="mt-1">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}
              className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border-light px-3 py-2 text-[13px] font-medium text-text hover:bg-white/[0.05] disabled:opacity-50 @lg:w-auto">
              <Upload className="h-3.5 w-3.5" /> Import kit…
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pickFile(f); }} />
          </div>
        </div>
      </div>

      {pending && (
        <div className="mt-4 rounded-lg bg-white/[0.035] p-4" role="dialog" aria-label="Import brand kit">
          <p className="text-sm font-medium text-text">Import “{pending.kit.name}”?</p>
          <ul className="mt-2 space-y-1 text-[13px] text-text-muted">
            <li>{pending.summary.templates} saved templates will be added{pending.summary.clashes.length ? ` (${pending.summary.clashes.length} with names you already use get “(${pending.kit.name})” added)` : ''}.</li>
            {pending.summary.tweaks > 0 && <li>{pending.summary.tweaks} built-in template tweaks</li>}
            {pending.summary.hasStyle && <li>Caption and title style</li>}
            {pending.summary.hasLogo && <li>Logo</li>}
          </ul>
          <label className="mt-3 flex items-start gap-2 text-[13px] text-text">
            <input type="checkbox" checked={replaceLook} onChange={(e) => setReplaceLook(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" />
            <span>Also replace my current caption and title style, template tweaks and logo</span>
          </label>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => void confirmImport()} disabled={busy}
              className="rounded-lg bg-white px-3 py-2 text-[13px] font-semibold text-black disabled:opacity-50">Import</button>
            <button type="button" onClick={() => setPending(null)} className="rounded-lg px-3 py-2 text-[13px] text-text-muted hover:text-text">Cancel</button>
          </div>
        </div>
      )}
      {message && <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'mt-3 text-[13px] text-error' : 'mt-3 text-[13px] text-success'}>{message.text}</p>}
    </section>
  );
}
