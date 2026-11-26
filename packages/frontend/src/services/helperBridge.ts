/**
 * Ask the OpenClip helper extension (when installed) to fetch a URL for us.
 * Extensions aren't limited by other sites' CORS rules, so photo searches
 * and downloads keep working where the browser would block them.
 */

let seq = 0;
const waiting = new Map<number, (r: { ok: boolean; text?: string; b64?: string; mime?: string; error?: string }) => void>();
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const d = e.data as { source?: string; type?: string; id?: number };
    if (d?.source !== 'openclip-helper' || d.type !== 'fetch-result' || d.id == null) return;
    const done = waiting.get(d.id);
    if (done) { waiting.delete(d.id); done(e.data); }
  });
}

export const helperAvailable = () => typeof document !== 'undefined' && !!document.documentElement.dataset.openclipHelper
  && Number(document.documentElement.dataset.openclipHelper) >= 1.2;

export function helperFetch(url: string, kind: 'text' | 'bytes', timeoutMs = 20000): Promise<{ ok: boolean; text?: string; b64?: string; mime?: string; error?: string }> {
  listen();
  const id = ++seq;
  return new Promise((resolve) => {
    const t = window.setTimeout(() => { waiting.delete(id); resolve({ ok: false, error: 'timeout' }); }, timeoutMs);
    waiting.set(id, (r) => { clearTimeout(t); resolve(r); });
    window.postMessage({ source: 'openclip-app', type: 'fetch', id, url, kind }, '*');
  });
}
