import { useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { useCustomFonts } from '@/lib/useCustomFonts';

/** Upload your own font files; they appear in every font picker. */
export function FontsPanel() {
  const fonts = useCustomFonts();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (file: File) => {
    setBusy(true);
    setError(null);
    try { await (await import('@/services/customFonts')).addCustomFont(file); }
    catch (err) { setError((err as Error).message || 'That font couldn’t be added.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-text">Fonts</h3>
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-[13px] text-text hover:bg-white/[0.05] disabled:opacity-50">
          <Upload className="h-3.5 w-3.5" /> {busy ? 'Adding…' : 'Add a font'}
        </button>
        <input ref={inputRef} type="file" accept=".ttf,.otf,.woff,.woff2" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void add(f); }} />
      </div>
      <p className="text-[13px] text-text-dim">Upload a .ttf, .otf, .woff or .woff2 file. It’s saved in this browser and shows up in every font picker, for captions and titles.</p>
      {error && <p role="alert" className="text-[13px] text-error">{error}</p>}
      {fonts.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {fonts.map((f) => (
            <li key={f.family} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span className="block truncate text-lg text-text" style={{ fontFamily: `'${f.family}', sans-serif` }}>{f.family}</span>
                <span className="block text-xs text-text-dim">{f.filename} · {(f.size / 1024).toFixed(0)} KB</span>
              </span>
              <button type="button" aria-label={`Remove ${f.family}`}
                onClick={() => void import('@/services/customFonts').then((m) => m.removeCustomFont(f.family))}
                className="rounded-md p-1.5 text-text-dim hover:bg-error/15 hover:text-error">
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
