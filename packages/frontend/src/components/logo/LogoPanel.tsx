import { useState, useRef, useEffect } from 'react';
import { Upload } from 'lucide-react';
import { Pills } from '@/components/ui/choice';
import { NumberControl } from '@/components/styles/EditorControls';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { opfsWriteFile, opfsGetBlobUrl } from '@/services/opfs';
import { dbRegisterFile } from '@/services/db';
import type { LogoConfig } from '@/types';

interface LogoPanelProps {
  onLogoChange?: (config: LogoConfig | null) => void;
}

export function LogoPanel({ onLogoChange }: LogoPanelProps) {
  const project = useProjectStore((s) => s.currentProject);
  const updateCurrentProject = useProjectStore((s) => s.updateCurrentProject);
  const draftLogo = useStyleStore((s) => s.draftLogo);
  const setDraftLogo = useStyleStore((s) => s.setDraftLogo);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Derive live from store so dragging/resizing the logo on the preview always
  // updates the numbers here (never overwrites with stale local state).
  const config: LogoConfig | null = project ? (project.logo_config ?? null) : draftLogo;
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    onLogoChange?.(config);
  }, [config?.file_id, config?.x, config?.y, config?.size, config?.opacity]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!config?.file_id) {
      setBlobUrl(null);
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;
    opfsGetBlobUrl(config.file_id)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => console.error('Failed to load logo preview:', err));
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [config?.file_id]);

  const saveConfig = async (newConfig: LogoConfig | null) => {
    onLogoChange?.(newConfig);
    if (project) {
      await updateCurrentProject({ logo_config: newConfig ?? undefined });
    } else {
      setDraftLogo(newConfig);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const opfsId = project?.project_id
        ? `${project.project_id}_logo_${crypto.randomUUID()}`
        : `kit_draft_logo_${crypto.randomUUID()}`;
      await opfsWriteFile(opfsId, file);
      if (project?.project_id) {
        await dbRegisterFile({
          file_id: opfsId,
          opfs_id: opfsId,
          project_id: project.project_id,
          filename: file.name,
          file_type: 'logo',
          size_bytes: file.size,
        });
      }

      const newConfig: LogoConfig = {
        file_id: opfsId,
        filename: file.name,
        x: config?.x ?? 50,
        y: config?.y ?? 85,
        size: config?.size ?? 15,
        opacity: config?.opacity ?? 1,
      };
      await saveConfig(newConfig);
    } catch (err) {
      console.error('Logo import failed:', err);
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemove = () => {
    void saveConfig(null);
  };

  const updateField = (field: keyof LogoConfig, value: number) => {
    if (!config || !Number.isFinite(value)) return;
    void saveConfig({ ...config, [field]: value });
  };
  const place = (patch: Partial<LogoConfig>) => { if (config) void saveConfig({ ...config, ...patch }); };
  const spots: Array<{ id: string; label: string; x: number; y: number }> = [
    { id: 'tl', label: 'Top left', x: 14, y: 8 }, { id: 'tr', label: 'Top right', x: 86, y: 8 },
    { id: 'bl', label: 'Bottom left', x: 14, y: 92 }, { id: 'br', label: 'Bottom right', x: 86, y: 92 },
  ];
  const spot = config ? spots.find((p) => Math.abs(p.x - config.x) < 1 && Math.abs(p.y - config.y) < 1)?.id ?? 'custom' : 'custom';
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f && fileInputRef.current) {
      const dt = new DataTransfer(); dt.items.add(f);
      fileInputRef.current.files = dt.files;
      fileInputRef.current.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  return (
    <div className="max-w-[640px] space-y-6">
      <input ref={fileInputRef} type="file" accept="image/png,image/svg+xml,image/webp,image/jpeg" className="hidden" onChange={handleUpload} />
      <div>
        <h4 className="text-[13px] font-semibold text-text">Logo</h4>
        <p className="mt-0.5 text-xs leading-5 text-text-dim">Shown on every clip. Drag it on the preview to move it; pull its corner to resize.</p>
      </div>

      {!config ? (
        <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading}
          onDragOver={(e) => e.preventDefault()} onDrop={onDrop}
          className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/[0.14] px-4 py-8 text-center hover:border-white/25 hover:bg-white/[0.02] disabled:opacity-60">
          <Upload className="h-5 w-5 text-text-dim" />
          <span className="text-[13px] font-medium text-text">{uploading ? 'Adding your logo…' : 'Choose your logo'}</span>
          <span className="text-xs text-text-dim">Or drop it here. PNG or SVG with a see-through background works best.</span>
        </button>
      ) : (
        <>
          <div className="flex items-center gap-4 rounded-xl border border-white/[0.08] p-3" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#2a2e36_0_25%,#20232a_0_50%)] bg-[length:12px_12px]">
              {blobUrl && <img src={blobUrl} alt="Your logo" className="max-h-full max-w-full object-contain" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-text" title={config.filename}>{config.filename}</p>
              <div className="mt-1.5 flex gap-3 text-xs">
                <button type="button" onClick={() => fileInputRef.current?.click()} className="font-medium text-text-muted underline decoration-white/25 underline-offset-2 hover:text-text">{uploading ? 'Adding…' : 'Replace'}</button>
                <button type="button" onClick={handleRemove} className="font-medium text-text-muted underline decoration-white/25 underline-offset-2 hover:text-error">Remove</button>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs text-text-muted">Place it</span>
            <Pills label="Logo position" value={spot}
              onChange={(id) => { const p = spots.find((x) => x.id === id); if (p) place({ x: p.x, y: p.y }); }}
              options={[...spots.map((p) => ({ value: p.id, label: p.label })), ...(spot === 'custom' ? [{ value: 'custom', label: 'Your spot' }] : [])]} />
          </div>
          <NumberControl label="Size" value={Math.round(config.size)} min={3} max={90} unit="%" onChange={(v) => updateField('size', v)} />
          <NumberControl label="Opacity" value={Math.round(config.opacity * 100)} min={10} max={100} unit="%" onChange={(v) => updateField('opacity', v / 100)} />
          <NumberControl label="Left to right" value={Math.round(config.x)} min={0} max={100} unit="%" onChange={(v) => updateField('x', v)} />
          <NumberControl label="Height (from the top)" value={Math.round(config.y)} min={0} max={100} unit="%" onChange={(v) => updateField('y', v)} />
        </>
      )}
    </div>
  );
}
