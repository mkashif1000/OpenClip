import { useState, useRef, useEffect } from 'react';
import { Image, Upload, X, ChevronUp, ChevronDown } from 'lucide-react';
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

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-text flex items-center gap-2">
        <Image className="w-4 h-4" />
        Logo/Overlay
      </h3>

      {!config ? (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleUpload}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-white/20 glass-subtle text-text hover:bg-white/5 hover:border-white/40 text-sm font-medium transition-all w-full justify-center disabled:opacity-50"
          >
            <Upload className="w-4 h-4" />
            {uploading ? 'Importing...' : 'Import Logo Image'}
          </button>
          <p className="text-xs text-text-dim">Stored locally in this browser (PNG, SVG, WebP). Drag and resize directly on the preview.</p>
        </>
      ) : (
        <>
          {/* Logo preview + remove */}
          <div className="flex items-center gap-3 p-2 rounded-xl glass-subtle border border-white/5 shadow-soft">
            {blobUrl && (
              <img src={blobUrl} alt="Logo" className="w-10 h-10 object-contain rounded bg-black/20" />
            )}
            <span className="text-xs font-medium text-text truncate flex-1">{config.filename}</span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-xs font-medium text-text-dim hover:text-white transition-colors shrink-0"
            >
              Change
            </button>
            <button
              type="button"
              onClick={handleRemove}
              aria-label="Remove logo"
              className="p-1.5 rounded-lg hover:bg-white/10 text-text-muted hover:text-error transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleUpload}
            />
          </div>

          {/* Position & size controls */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {[
              { label: 'X Position', field: 'x' as keyof LogoConfig, min: 0, max: 100, val: Math.round(config.x), suffix: '%' },
              { label: 'Y Position', field: 'y' as keyof LogoConfig, min: 0, max: 100, val: Math.round(config.y), suffix: '%' },
              { label: 'Size', field: 'size' as keyof LogoConfig, min: 3, max: 90, val: Math.round(config.size), suffix: '%' },
              { label: 'Opacity', field: 'opacity' as keyof LogoConfig, min: 0, max: 100, val: Math.round(config.opacity * 100), suffix: '%', scale: 100 },
            ].map(({ label, field, min, max, val, suffix, scale }) => (
              <div key={field}>
                <label className="text-xs text-text-dim block mb-1">{label}</label>
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-between bg-black/30 border border-white/10 rounded-lg p-1 w-20 shadow-inner">
                    <input
                      type="number" min={min} max={max}
                      value={val}
                      onChange={(e) => updateField(field, scale ? Math.min(max, Math.max(min, Number(e.target.value))) / scale : Math.min(max, Math.max(min, Number(e.target.value))))}
                      className="w-full bg-transparent text-text text-xs font-mono text-center focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <div className="flex flex-col border-l border-white/10 pl-1">
                      <button
                        type="button"
                        onClick={() => updateField(field, scale ? Math.min(max, val + 1) / scale : Math.min(max, val + 1))}
                        className="hover:bg-white/10 rounded px-0.5 text-text-dim hover:text-white transition-colors"
                      >
                        <ChevronUp className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateField(field, scale ? Math.max(min, val - 1) / scale : Math.max(min, val - 1))}
                        className="hover:bg-white/10 rounded px-0.5 text-text-dim hover:text-white transition-colors"
                      >
                        <ChevronDown className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                  <span className="text-xs text-text-dim">{suffix}</span>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-text-dim">Tip: you can also drag and resize the logo directly on the preview.</p>
        </>
      )}
    </div>
  );
}
