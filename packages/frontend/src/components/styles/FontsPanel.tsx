import { useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { useCustomFonts } from '@/lib/useCustomFonts';

/** Your own font files: saved in this browser, offered in every font picker. */
export function FontsPanel() {
  const fonts = useCustomFonts();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (files: File[]) => {
    setBusy(true);
    setError(null);
    try { for (const f of files) await (await import('@/services/customFonts')).addCustomFont(f); }
    catch (err) { setError((err as Error).message || 'That font couldn’t be added.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="max-w-[640px] space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-text">Your fonts</h4>
          <p className="mt-0.5 text-xs leading-5 text-text-dim">They show up in every font picker, for captions, titles and text. Saved in this browser.</p>
        </div>
        {fonts.length > 0 && (
          <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-50">
            <Upload className="h-3.5 w-3.5" /> {busy ? 'Adding…' : 'Add a font'}
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" multiple accept=".ttf,.otf,.woff,.woff2" className="hidden"
        onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void add(f); }} />

      {fonts.length === 0 ? (
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = Array.from(e.dataTransfer.files ?? []); if (f.length) void add(f); }}
          className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/[0.14] px-4 py-8 text-center hover:border-white/25 hover:bg-white/[0.02] disabled:opacity-60">
          <Upload className="h-5 w-5 text-text-dim" />
          <span className="text-[13px] font-medium text-text">{busy ? 'Adding…' : 'Add a font file'}</span>
          <span className="text-xs text-text-dim">Or drop one here. TTF, OTF, WOFF or WOFF2.</span>
        </button>
      ) : (
        <ul className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08]"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = Array.from(e.dataTransfer.files ?? []); if (f.length) void add(f); }}>
          {fonts.map((f) => (
            <li key={f.family} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xl leading-tight text-text" style={{ fontFamily: `'${f.family}', sans-serif` }}>Make every word count</span>
                <span className="mt-1 flex gap-3 text-xs text-text-dim">
                  <span className="truncate font-medium text-text-muted">{f.family}</span>
                  <span className="truncate">{f.filename}</span>
                  <span className="shrink-0 tabular-nums">{(f.size / 1024).toFixed(0)} KB</span>
                </span>
              </span>
              <button type="button" aria-label={`Remove ${f.family}`} title="Remove"
                onClick={() => void import('@/services/customFonts').then((m) => m.removeCustomFont(f.family))}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-dim hover:bg-error/10 hover:text-error">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-xs text-error">{error}</p>}
    </div>
  );
}
