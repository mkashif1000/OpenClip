/**
 * The OpenClip helper extension (packages/extension): lets Google Images show
 * inside the B-roll picker. Offered as a zip built in the browser from the
 * extension's own files, so the download always matches this version.
 */
import manifest from '../../../extension/manifest.json?raw';
import openclip from '../../../extension/openclip.js?raw';
import background from '../../../extension/background.js?raw';
import google from '../../../extension/google.js?raw';
import readme from '../../../extension/README.md?raw';
import welcomeHtml from '../../../extension/welcome.html?raw';
import welcomeJs from '../../../extension/welcome.js?raw';

export const HELPER_SEEN_KEY = 'openclip_helper_seen';

export async function downloadHelper(): Promise<void> {
  const { createZip } = await import('./zip');
  const enc = new TextEncoder();
  const files: Array<[string, string]> = [['manifest.json', manifest], ['openclip.js', openclip], ['background.js', background], ['google.js', google], ['welcome.html', welcomeHtml], ['welcome.js', welcomeJs], ['README.md', readme]];
  // Files at the top of the zip: Windows "Extract All" makes an
  // openclip-helper folder with manifest.json directly inside (pick that one).
  const blob = createZip(files.map(([name, text]) => ({ name, data: enc.encode(text) })));
  const { downloadBlob } = await import('./renderService');
  downloadBlob(blob, 'openclip-helper.zip');
}

export function googleFrameUrl(q: string): string {
  return `https://www.google.com/search?udm=2&q=${encodeURIComponent(q)}`;
}

/** The helper marks OpenClip pages when it's installed. */
export const helperInstalled = () => !!document.documentElement.dataset.openclipHelper;

/** Bytes posted by the helper → a File. */
export function helperFile(msg: { mime: string; b64: string; title?: string }, fallbackName: string): File {
  const bin = atob(msg.b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ext = msg.mime.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  const name = (msg.title || fallbackName).replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'picture';
  return new File([bytes], `${name}.${ext}`, { type: msg.mime });
}
