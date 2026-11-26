import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Loader2, RefreshCw, Trash2, ShieldCheck, Cpu, MemoryStick } from 'lucide-react';
import {
  scanStorage, deleteStorageItems, keepFilesSafe, freeMemory, pageMemoryBytes, formatBytes,
  KIND_LABEL, type StorageKind, type StorageReport,
} from '@/services/storageService';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { cn } from '@/lib/cn';

const KIND_COLOR: Record<StorageKind | 'models', string> = {
  video: '#FFD43B', export: '#4ADE80', broll: '#60A5FA', transcript: '#C084FC', voice: '#F472B6',
  music: '#FB923C', logo: '#94A3B8', font: '#2DD4BF', library: '#38BDF8', other: '#64748B', models: '#F87171',
};

/**
 * Settings → Storage: what OpenClip keeps on this device, grouped so it's
 * obvious what is big and what is safe to remove, plus a way to free memory.
 */
export function StoragePanel() {
  const [report, setReport] = useState<StorageReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [memory, setMemory] = useState(pageMemoryBytes());
  const [note, setNote] = useState('');
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const currentId = useProjectStore((s) => s.currentProjectId);

  const refresh = useCallback(async () => {
    setReport(await scanStorage());
    setMemory(pageMemoryBytes());
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (key: string, fn: () => Promise<void>, done?: string) => {
    setBusy(key); setNote('');
    try { await fn(); await refresh(); if (done) setNote(done); } finally { setBusy(null); }
  };

  if (!report) {
    return <div className="flex items-center gap-2 p-2 text-sm text-text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Measuring storage…</div>;
  }

  const byKind = new Map<StorageKind, number>();
  for (const i of report.items) byKind.set(i.kind, (byKind.get(i.kind) ?? 0) + i.size);
  const files = report.items.reduce((s, i) => s + i.size, 0);
  const segments = [...byKind.entries()].map(([k, v]) => ({ key: k as StorageKind | 'models', label: KIND_LABEL[k], bytes: v }))
    .concat(report.modelsBytes ? [{ key: 'models' as const, label: 'AI models', bytes: report.modelsBytes }] : [])
    .sort((a, b) => b.bytes - a.bytes);
  const known = files + report.modelsBytes;
  const browserOther = Math.max(0, report.usage - known);
  const unused = report.items.filter((i) => i.unused);
  const unusedBytes = unused.reduce((s, i) => s + i.size, 0);
  const exportsAll = report.items.filter((i) => i.kind === 'export');
  const scale = Math.max(report.usage, known, 1);

  return (
    <div className="space-y-6 text-sm">
      <header>
        <h2 className="text-lg font-semibold text-text">Storage</h2>
        <p className="mt-1 text-[13px] text-text-muted">Everything below is saved in this browser on this device. Nothing is uploaded.</p>
      </header>

      {/* Usage */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-2xl font-semibold tabular-nums text-text">{formatBytes(report.usage)}</p>
          <p className="text-xs text-text-dim">{report.quota ? `of about ${formatBytes(report.quota)} the browser allows` : ''}</p>
        </div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]" role="img"
          aria-label={segments.map((s) => `${s.label} ${formatBytes(s.bytes)}`).join(', ')}>
          {segments.map((s) => <span key={s.key} style={{ width: `${(s.bytes / scale) * 100}%`, background: KIND_COLOR[s.key] }} />)}
          {browserOther > 0 && <span style={{ width: `${(browserOther / scale) * 100}%` }} className="bg-white/20" />}
        </div>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          {segments.map((s) => (
            <li key={s.key} className="flex items-center gap-2 text-text-muted">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: KIND_COLOR[s.key] }} />
              <span className="min-w-0 flex-1 truncate">{s.label}</span>
              <span className="tabular-nums text-text">{formatBytes(s.bytes)}</span>
            </li>
          ))}
          {browserOther > 1024 * 1024 && (
            <li className="flex items-center gap-2 text-text-muted" title="Voices, the AI runtime, the video engine and other browser caches">
              <span className="h-2 w-2 shrink-0 rounded-full bg-white/30" />
              <span className="min-w-0 flex-1 truncate">Voices and browser caches</span>
              <span className="tabular-nums text-text">{formatBytes(browserOther)}</span>
            </li>
          )}
        </ul>
        {!report.persisted && (
          <div className="flex items-start gap-3 rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/[0.07]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-text">The browser may clear these files if the device runs low on space.</p>
              <button type="button" disabled={!!busy} onClick={() => void run('persist', async () => { const ok = await keepFilesSafe(); setNote(ok ? 'Your files are now protected from automatic clearing.' : 'The browser didn’t allow it. Installing OpenClip as an app or bookmarking it usually helps.'); })}
                className="mt-2 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">Keep my files</button>
            </div>
          </div>
        )}
      </section>

      {/* Quick clean-ups */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-text">Free up space</h3>
        <CleanupRow
          title="Unused files" detail={unused.length ? `${unused.length} files nothing uses any more: removed B-roll, old exports, leftovers of deleted projects.` : 'Nothing unused right now.'}
          size={unusedBytes} disabled={!unused.length || !!busy} busy={busy === 'unused'} action="Delete"
          onClick={() => void run('unused', () => deleteStorageItems(unused.map((i) => i.id)), `Freed ${formatBytes(unusedBytes)}.`)}
        />
        <CleanupRow
          title="Exported clips" detail="Your finished MP4s. Download what you want first; you can export again any time."
          size={exportsAll.reduce((s, i) => s + i.size, 0)} disabled={!exportsAll.length || !!busy} busy={busy === 'exports'} action="Delete all"
          onClick={() => {
            if (!window.confirm('Delete every exported clip from this browser? Projects and edits stay; you can export again.')) return;
            void run('exports', async () => {
              await deleteStorageItems(exportsAll.map((i) => i.id));
              const { useProcessingStore } = await import('@/stores/processingStore');
              if (!useProcessingStore.getState().isProcessing) useProcessingStore.setState({ outputBlobs: {} });
            }, 'Exported clips deleted.');
          }}
        />
        <CleanupRow
          icon={<Cpu className="h-4 w-4" />} title="AI models" detail="Speech, translation, face and other models you downloaded."
          size={report.modelsBytes} action="Manage" disabled={false} busy={false}
          onClick={() => useSettingsStore.getState().openSettings('models')}
        />
      </section>

      {/* Projects */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-text">By project</h3>
        {report.projects.length === 0 && <p className="text-xs text-text-dim">No projects yet.</p>}
        <ul className="divide-y divide-white/[0.06] rounded-xl ring-1 ring-white/[0.07]">
          {report.projects.map((p) => {
            const expanded = open === p.id;
            const kinds = new Map<StorageKind, { bytes: number; ids: string[]; unused: number }>();
            for (const i of p.items) {
              const k = kinds.get(i.kind) ?? { bytes: 0, ids: [], unused: 0 };
              k.bytes += i.size; k.ids.push(i.id); if (i.unused) k.unused++;
              kinds.set(i.kind, k);
            }
            return (
              <li key={p.id}>
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : p.id)}
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-white/[0.03]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-text">{p.name}{p.id === currentId && <span className="ml-2 text-xs font-normal text-text-dim">open now</span>}</span>
                    <span className="text-xs text-text-dim">{p.items.length} files</span>
                  </span>
                  <span className="tabular-nums text-[13px] text-text">{formatBytes(p.size)}</span>
                  <ChevronDown className={cn('h-4 w-4 text-text-dim transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
                </button>
                {expanded && (
                  <div className="space-y-1 px-3.5 pb-3.5">
                    {[...kinds.entries()].sort((a, b) => b[1].bytes - a[1].bytes).map(([k, v]) => {
                      const removable = k === 'export' || k === 'broll' || k === 'voice';
                      return (
                        <div key={k} className="flex items-center gap-2.5 rounded-lg bg-white/[0.03] px-3 py-2 text-xs">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: KIND_COLOR[k] }} />
                          <span className="min-w-0 flex-1 text-text-muted">{KIND_LABEL[k]} <span className="text-text-dim">· {v.ids.length}{v.unused ? `, ${v.unused} unused` : ''}</span></span>
                          <span className="tabular-nums text-text">{formatBytes(v.bytes)}</span>
                          {removable && (
                            <button type="button" disabled={!!busy} aria-label={`Delete ${KIND_LABEL[k].toLowerCase()} in ${p.name}`}
                              onClick={() => {
                                const what = k === 'export' ? 'exported clips (you can export again)' : `${KIND_LABEL[k].toLowerCase()} files. Clips that use them will lose them`;
                                if (!window.confirm(`Delete ${v.ids.length} ${what}?`)) return;
                                void run(`${p.id}:${k}`, () => deleteStorageItems(v.ids), `Deleted ${KIND_LABEL[k].toLowerCase()} from ${p.name}.`);
                              }}
                              className="rounded-md p-1 text-text-dim hover:bg-error/15 hover:text-error disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>
                          )}
                        </div>
                      );
                    })}
                    <button type="button" disabled={!!busy}
                      onClick={() => {
                        if (!window.confirm(`Delete the project “${p.name}” and all ${formatBytes(p.size)} of its files? This can’t be undone.`)) return;
                        void run(`del:${p.id}`, () => deleteProject(p.id), `Deleted “${p.name}”.`);
                      }}
                      className="mt-1 flex items-center gap-1.5 text-xs text-error/90 hover:text-error disabled:opacity-40">
                      <Trash2 className="h-3.5 w-3.5" /> Delete this project
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* Memory */}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-text">Memory</h3>
        <div className="flex items-start gap-3 rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/[0.07]">
          <MemoryStick className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] text-text">{memory != null ? <>This page is using about <span className="tabular-nums">{formatBytes(memory)}</span> of memory.</> : 'Unload AI models and finished exports to make the computer feel faster.'}</p>
            <p className="mt-0.5 text-xs text-text-dim">Freeing memory unloads AI models (they load again from disk when needed) and drops exports from memory (they stay saved).</p>
            <button type="button" disabled={!!busy} onClick={() => void run('mem', freeMemory, 'Memory freed.')}
              className="mt-2 rounded-lg px-3 py-1.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50">
              {busy === 'mem' ? 'Freeing…' : 'Free memory'}
            </button>
          </div>
        </div>
      </section>

      <div className="flex items-center justify-between gap-3">
        <p role="status" className="text-xs text-success">{note}</p>
        <button type="button" onClick={() => void refresh()} className="flex items-center gap-1.5 text-xs text-text-muted hover:text-text">
          <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} /> Refresh
        </button>
      </div>
    </div>
  );
}

function CleanupRow({ title, detail, size, action, onClick, disabled, busy, icon }: {
  title: string; detail: string; size: number; action: string; onClick: () => void; disabled: boolean; busy: boolean; icon?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-3.5 py-3 ring-1 ring-white/[0.07]">
      {icon && <span className="shrink-0 text-text-muted">{icon}</span>}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-text">{title} <span className="ml-1 tabular-nums font-normal text-text-muted">{formatBytes(size)}</span></p>
        <p className="text-xs text-text-dim">{detail}</p>
      </div>
      <button type="button" onClick={onClick} disabled={disabled}
        className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-40">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : action}
      </button>
    </div>
  );
}
