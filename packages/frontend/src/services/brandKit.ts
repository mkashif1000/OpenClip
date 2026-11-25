/**
 * Brand kit: one file that carries a team's look — saved templates, tweaks to
 * the built-in templates, the project style and the logo. Teammates import it
 * to get the same look, with no account or server.
 */

import type { StyleConfig, Template } from '@/types';
import type { TemplateOverride } from '@/lib/templateOverrides';

const KIND = 'openclip-brand-kit';
const OVERRIDES_KEY = 'openclip:template-overrides:v1';

export interface BrandKit {
  kind: typeof KIND;
  version: 1;
  name: string;
  createdAt: string;
  templates: Array<Omit<Template, 'template_id'>>;
  overrides: Record<string, TemplateOverride>;
  styles?: StyleConfig;
  logo?: { dataUrl: string; filename: string; x: number; y: number; size: number; opacity: number };
}

function readOverrides(): Record<string, TemplateOverride> {
  try { return JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}'); } catch { return {}; }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function buildBrandKit(name: string): Promise<BrandKit> {
  const { dbGetTemplates } = await import('./db');
  const { useStyleStore } = await import('@/stores/styleStore');
  const { useProjectStore } = await import('@/stores/projectStore');
  const templates = (await dbGetTemplates()).map(({ template_id: _id, ...rest }) => { void _id; return rest; });
  const project = useProjectStore.getState().currentProject;
  let logo: BrandKit['logo'];
  const lc = project?.logo_config;
  if (lc?.file_id) {
    try {
      const { opfsReadFile } = await import('./opfs');
      const file = await opfsReadFile(lc.file_id);
      if (file.size < 2_000_000) {
        logo = { dataUrl: await blobToDataUrl(file), filename: lc.filename, x: lc.x, y: lc.y, size: lc.size, opacity: lc.opacity };
      }
    } catch { /* logo missing — export the rest */ }
  }
  return {
    kind: KIND, version: 1, name: name.trim() || 'Brand kit', createdAt: new Date().toISOString(),
    templates, overrides: readOverrides(), styles: useStyleStore.getState().styles, logo,
  };
}

/** Validates an imported file. Throws a readable error when it isn't a kit. */
export function parseBrandKit(text: string): BrandKit {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('This file isn’t a brand kit (it isn’t valid JSON).'); }
  const k = data as Partial<BrandKit>;
  if (!k || k.kind !== KIND) throw new Error('This file isn’t an OpenClip brand kit.');
  if (!Array.isArray(k.templates) || typeof k.overrides !== 'object' || !k.overrides) throw new Error('This brand kit is incomplete.');
  for (const t of k.templates) {
    if (!t || typeof t.name !== 'string' || !t.styles?.subtitle || !t.styles?.title) throw new Error('A template in this brand kit is damaged.');
  }
  if (k.logo && !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(k.logo.dataUrl)) throw new Error('The logo in this brand kit isn’t a supported image.');
  return k as BrandKit;
}

export interface BrandKitSummary { templates: number; tweaks: number; hasStyle: boolean; hasLogo: boolean; clashes: string[] }

export function summarizeBrandKit(kit: BrandKit, existingNames: string[]): BrandKitSummary {
  const names = new Set(existingNames.map((n) => n.toLowerCase()));
  return {
    templates: kit.templates.length,
    tweaks: Object.keys(kit.overrides).length,
    hasStyle: !!kit.styles,
    hasLogo: !!kit.logo,
    clashes: kit.templates.filter((t) => names.has(t.name.toLowerCase())).map((t) => t.name),
  };
}

/**
 * Apply a kit. Templates are ADDED (same-name ones get " (kit)" appended, so
 * nothing is overwritten); built-in template tweaks and the project style are
 * replaced only when `replaceLook` is true.
 */
export async function applyBrandKit(kit: BrandKit, opts: { replaceLook: boolean }): Promise<Template[]> {
  const { dbGetTemplates, dbSaveTemplate } = await import('./db');
  const existing = new Set((await dbGetTemplates()).map((t) => t.name.toLowerCase()));
  const added: Template[] = [];
  for (const t of kit.templates) {
    const name = existing.has(t.name.toLowerCase()) ? `${t.name} (${kit.name})` : t.name;
    const tmpl: Template = { ...t, name, template_id: crypto.randomUUID().slice(0, 8) };
    await dbSaveTemplate(tmpl);
    added.push(tmpl);
  }
  if (opts.replaceLook) {
    const merged = { ...readOverrides(), ...kit.overrides };
    try { localStorage.setItem(OVERRIDES_KEY, JSON.stringify(merged)); } catch { /* storage full */ }
    if (kit.styles) {
      const { useStyleStore } = await import('@/stores/styleStore');
      const st = useStyleStore.getState();
      // Keep this computer's export choices (size, quality, options); take the look.
      st.setSubtitleStyle(kit.styles.subtitle);
      st.setTitleStyle(kit.styles.title);
    }
    if (kit.logo) {
      const { useProjectStore } = await import('@/stores/projectStore');
      const ps = useProjectStore.getState();
      const project = ps.currentProject;
      if (project) {
        const blob = await (await fetch(kit.logo.dataUrl)).blob();
        const file = new File([blob], kit.logo.filename || 'logo.png', { type: blob.type });
        const { opfsWriteFile } = await import('./opfs');
        const opfsId = `${project.project_id}_logo`;
        await opfsWriteFile(opfsId, file);
        await ps.updateCurrentProject({ logo_config: {
          file_id: opfsId, filename: file.name, x: kit.logo.x, y: kit.logo.y, size: kit.logo.size, opacity: kit.logo.opacity,
        } });
      }
    }
  }
  return added;
}

export function downloadBrandKit(kit: BrandKit): void {
  const blob = new Blob([JSON.stringify(kit, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${kit.name.replace(/[^\w-]+/g, '_') || 'brand'}.openclip-kit.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
