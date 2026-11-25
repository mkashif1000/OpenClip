/**
 * Your own fonts (.ttf, .otf, .woff, .woff2). The file is kept in browser
 * storage and registered with the page and with the export worker, so the
 * preview and the exported video use exactly the same font.
 */

const KEY = 'openclip_custom_fonts';
const MAX_BYTES = 8 * 1024 * 1024;

export interface CustomFont { family: string; fileId: string; filename: string; size: number }

export function listCustomFonts(): CustomFont[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]') as CustomFont[]; } catch { return []; }
}

function save(list: CustomFont[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full */ }
  window.dispatchEvent(new Event('openclip:fonts-changed'));
}

export function isCustomFont(family: string | null | undefined): boolean {
  return !!family && listCustomFonts().some((f) => f.family === family);
}

const registered = new Set<string>();

async function registerBytes(family: string, data: ArrayBuffer, set: FontFaceSet): Promise<void> {
  const face = new FontFace(family, data);
  await face.load();
  set.add(face);
}

/** Register every saved font with the page (once per family). */
export async function registerCustomFonts(): Promise<void> {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  const { opfsReadFile } = await import('./opfs');
  for (const f of listCustomFonts()) {
    if (registered.has(f.family)) continue;
    try {
      await registerBytes(f.family, await (await opfsReadFile(f.fileId)).arrayBuffer(), document.fonts);
      registered.add(f.family);
    } catch (err) {
      console.warn('Custom font failed to load:', f.family, err);
    }
  }
}

/** Add a font file. The family name comes from the file name unless given. */
export async function addCustomFont(file: File, familyName?: string): Promise<CustomFont> {
  if (!/\.(ttf|otf|woff2?)$/i.test(file.name)) throw new Error('Choose a .ttf, .otf, .woff or .woff2 font file.');
  if (file.size > MAX_BYTES) throw new Error('That font file is larger than 8 MB.');
  const family = (familyName || file.name.replace(/\.[^.]+$/, '')).replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'My Font';
  const data = await file.arrayBuffer();
  // Prove it is a real font before saving it.
  try { await new FontFace(family, data).load(); } catch { throw new Error('That file isn’t a font this browser can read.'); }
  const { opfsWriteFile } = await import('./opfs');
  const fileId = `font_${Date.now().toString(36)}`;
  await opfsWriteFile(fileId, file);
  const entry: CustomFont = { family, fileId, filename: file.name, size: file.size };
  save([...listCustomFonts().filter((f) => f.family !== family), entry]);
  await registerBytes(family, data, document.fonts);
  registered.add(family);
  return entry;
}

export async function removeCustomFont(family: string): Promise<void> {
  const f = listCustomFonts().find((x) => x.family === family);
  save(listCustomFonts().filter((x) => x.family !== family));
  if (f) { try { (await import('./opfs')).opfsDeleteFile?.(f.fileId); } catch { /* gone */ } }
}

/** Bytes for the custom fonts among `families`, to hand to the export worker. */
export async function customFontPayload(families: Array<string | null | undefined>): Promise<Array<{ family: string; data: ArrayBuffer }>> {
  const wanted = new Set(families.filter(Boolean) as string[]);
  const { opfsReadFile } = await import('./opfs');
  const out: Array<{ family: string; data: ArrayBuffer }> = [];
  for (const f of listCustomFonts()) {
    if (!wanted.has(f.family)) continue;
    try { out.push({ family: f.family, data: await (await opfsReadFile(f.fileId)).arrayBuffer() }); } catch { /* missing */ }
  }
  return out;
}

/** Used inside the worker: register fonts sent with a render request. */
export async function registerFontPayload(fonts: Array<{ family: string; data: ArrayBuffer }> | undefined): Promise<void> {
  const set = (self as unknown as { fonts?: FontFaceSet }).fonts;
  if (!set || !fonts?.length) return;
  for (const f of fonts) { try { await registerBytes(f.family, f.data, set); } catch { /* fallback font */ } }
}
