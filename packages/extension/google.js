// Runs only in Google pages shown *inside* an OpenClip tab (the background
// confirms the tab registered). Hover a picture and click "Add to clip": the
// best copy we can find (the full-size one when the picture is open in
// Google's side panel) is downloaded and sent to OpenClip.
(async () => {
  // Only the Google page OpenClip itself embeds (not Google's own inner frames).
  if (window.top === window || window.parent !== window.top) return;
  const ok = await new Promise((res) => chrome.runtime.sendMessage({ type: 'openclip-is-app-tab' }, (r) => res(!!r?.ok)));
  if (!ok) return;
  const post = (msg) => window.parent.postMessage({ source: 'openclip-helper', ...msg }, '*');
  post({ type: 'ready', version: 2 });

  // Back / Forward buttons in OpenClip's window.
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.source !== 'openclip-app') return;
    if (d.type === 'back') history.back();
    if (d.type === 'forward') history.forward();
  });

  // Sign-in, consent or "unusual traffic" pages: just let the user deal with them.
  if (!location.pathname.startsWith('/search')) return;

  const style = document.createElement('style');
  style.textContent = `
    #openclip-add { position: fixed; z-index: 2147483647; display: none; align-items: center; gap: 6px;
      background: #FFD43B; color: #16181d; font: 700 13px system-ui, sans-serif; padding: 7px 12px; border: 0; border-radius: 999px;
      box-shadow: 0 4px 14px #0007; cursor: pointer; }
    #openclip-add:hover { background: #ffe066; }
    #openclip-add[data-busy] { opacity: .7; cursor: wait; }`;
  document.documentElement.appendChild(style);
  const btn = document.createElement('button');
  btn.id = 'openclip-add';
  btn.type = 'button';
  btn.textContent = '＋ Add to clip';
  document.documentElement.appendChild(btn);

  const fetchBytes = (url) => new Promise((res) => chrome.runtime.sendMessage({ type: 'openclip-fetch', url }, (r) => res(r || { ok: false })));
  const dataUrlBytes = (u) => { const [h, b] = u.split(','); return { ok: true, mime: (h.match(/data:([^;]+)/) || [])[1] || 'image/jpeg', b64: b }; };
  const srcOf = (img) => img.currentSrc || img.src || '';
  /** The big picture in Google's side panel (its address is the original site's). */
  const isBigPreview = (img) => img.naturalWidth >= 300 && /^https?:/.test(srcOf(img)) && !/gstatic\.com|google\.com\/(logos|images\/branding)/.test(srcOf(img)) && img.getBoundingClientRect().width > 150;

  let target = null;
  const place = () => {
    if (!target || !target.isConnected) { btn.style.display = 'none'; return; }
    const r = target.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) { btn.style.display = 'none'; return; }
    btn.style.display = 'flex';
    btn.style.top = `${Math.max(4, r.top + 8)}px`;
    btn.style.left = `${Math.max(4, Math.min(innerWidth - btn.offsetWidth - 4, r.right - btn.offsetWidth - 8))}px`;
  };
  document.addEventListener('mouseover', (e) => {
    if (e.target === btn || btn.dataset.busy) return;
    const img = e.target instanceof HTMLImageElement ? e.target : null;
    if (img && img.getBoundingClientRect().width >= 80 && img.getBoundingClientRect().height >= 60) { target = img; place(); }
  }, true);
  addEventListener('scroll', place, true);
  addEventListener('resize', place);

  async function send(img) {
    btn.dataset.busy = '1';
    btn.textContent = 'Adding…';
    post({ type: 'adding' });
    try {
      const thumbSrc = srcOf(img);
      let best = isBigPreview(img) ? img : null;
      // A thumbnail: open Google's side panel and take the full-size picture.
      if (!best) {
        const before = new Set([...document.images]);
        img.click();
        const t0 = Date.now();
        while (Date.now() - t0 < 3000 && !best) {
          await new Promise((r) => setTimeout(r, 150));
          best = [...document.images].find((x) => x !== img && x.complete && isBigPreview(x) && (!before.has(x) || x.naturalWidth > img.naturalWidth * 1.5)) || null;
        }
      }
      for (const src of [best && srcOf(best), thumbSrc].filter(Boolean)) {
        const r = src.startsWith('data:') ? dataUrlBytes(src) : await fetchBytes(src);
        if (r.ok) {
          post({ type: 'image', mime: r.mime, b64: r.b64, url: src.startsWith('data:') ? '' : src, title: img.alt || document.querySelector('input[name=q], textarea[name=q]')?.value || '' });
          btn.textContent = 'Added ✓';
          return;
        }
      }
      post({ type: 'failed', error: 'That site doesn’t allow downloading this picture. Try another one.' });
      btn.textContent = 'Couldn’t download';
    } finally {
      setTimeout(() => { delete btn.dataset.busy; btn.textContent = '＋ Add to clip'; place(); }, 1400);
    }
  }

  // The button must never open the picture's site underneath it.
  for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'pointerup']) btn.addEventListener(ev, (e) => { e.stopPropagation(); e.preventDefault(); }, true);
  btn.addEventListener('click', (e) => {
    e.stopPropagation(); e.preventDefault();
    if (target && !btn.dataset.busy) void send(target);
  }, true);
})();
