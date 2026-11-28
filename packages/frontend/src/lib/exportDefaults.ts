import { LOOK_EXPORT_KEYS, type ExportSettings } from '@/types';

/**
 * "Set it up once": your export choices (auto-split, silence removal, speech
 * cleanup, quality, extra sizes, cards…) are remembered on this device and
 * used for every new project. The look itself comes from your template.
 */
const KEY = 'openclip_export_defaults';
/** Not carried to new projects: part of the template, sized per video, or about one video's language. */
const SKIP = new Set<string>([...LOOK_EXPORT_KEYS, 'width', 'height', 'caption_language', 'dub_voice']);

export function rememberedExportDefaults(): Partial<ExportSettings> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<ExportSettings>; } catch { return {}; }
}

export function rememberExportSettings(patch: Partial<ExportSettings>): void {
  const keep: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) if (!SKIP.has(k)) keep[k] = v;
  if (!Object.keys(keep).length) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...rememberedExportDefaults(), ...keep })); } catch { /* storage full */ }
}

export function forgetExportDefaults(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
