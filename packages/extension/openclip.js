// Runs on every page but does nothing unless the page is OpenClip (it has
// <meta name="openclip-app">). Then it tells the helper "this tab is
// OpenClip", so Google may be shown inside this tab's picker; marks the page
// so OpenClip knows the helper is installed; and fetches photo-search pages
// and pictures for OpenClip that the browser would otherwise block (CORS).
if (document.querySelector('meta[name="openclip-app"]')) {
  document.documentElement.dataset.openclipHelper = '1.3';
  chrome.runtime.sendMessage({ type: 'openclip-register' });
  window.addEventListener('message', (e) => {
    // (Firefox wraps window objects for extensions, so compare origins, not windows.)
    if (e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.source !== 'openclip-app' || d.type !== 'fetch' || typeof d.url !== 'string') return;
    chrome.runtime.sendMessage({ type: d.kind === 'text' ? 'openclip-fetch-text' : 'openclip-fetch', url: d.url }, (r) => {
      window.postMessage({ source: 'openclip-helper', type: 'fetch-result', id: d.id, ...(r || { ok: false, error: 'no reply' }) }, '*');
    });
  });
}
