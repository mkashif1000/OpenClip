// OpenClip helper, background part.
//
// 1. Tabs that run OpenClip register themselves. For those tabs only, Google
//    pages loaded *inside a frame* get their "X-Frame-Options" header removed
//    (a session rule scoped to that tab id), so OpenClip can show Google
//    Images in its picker. Every other tab and site is untouched.
// 2. Downloads a picture for the Google frame (pages can't read other sites'
//    images themselves) and hands the bytes back. Nothing is stored or sent
//    anywhere else.

const openclipTabs = new Set();

// After install: open the one-click "Allow" page when the browser hasn't
// granted website access yet (Firefox asks separately).
chrome.runtime.onInstalled?.addListener(async (d) => {
  if (d.reason !== 'install') return;
  const ok = await chrome.permissions.contains({ origins: ['<all_urls>'] }).catch(() => true);
  if (!ok) chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
});

// Two session rules per OpenClip tab, removed when the tab closes:
//  1. Google pages loaded in a frame: drop "X-Frame-Options" and mark them as
//     embeddable by OpenClip (which is cross-origin isolated for ffmpeg).
//  2. Everything loaded inside that tab's frames says it may be embedded
//     (Cross-Origin-Resource-Policy), which isolated pages require in every
//     browser, Firefox included.
// Rule ids must fit in 32 bits; tab ids can be large.
const ruleIds = (tabId) => { const k = (tabId % 500_000_000) * 2 + 1; return [k, k + 1]; };

async function allowGoogleFrames(tabId) {
  openclipTabs.add(tabId);
  const [a, b] = ruleIds(tabId);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [a, b],
    addRules: [{
      id: a,
      priority: 2,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'x-frame-options', operation: 'remove' },
          { header: 'cross-origin-resource-policy', operation: 'set', value: 'cross-origin' },
          { header: 'cross-origin-embedder-policy', operation: 'set', value: 'require-corp' },
        ],
      },
      condition: { tabIds: [tabId], requestDomains: ['google.com'], resourceTypes: ['sub_frame'] },
    }, {
      id: b,
      priority: 1,
      action: { type: 'modifyHeaders', responseHeaders: [{ header: 'cross-origin-resource-policy', operation: 'set', value: 'cross-origin' }] },
      condition: { tabIds: [tabId], resourceTypes: ['image', 'script', 'stylesheet', 'font', 'media', 'xmlhttprequest', 'other', 'ping'] },
    }],
  });
}

chrome.tabs?.onRemoved?.addListener((tabId) => {
  openclipTabs.delete(tabId);
  chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ruleIds(tabId) }).catch(() => {});
});

// The browser puts this background script to sleep when idle, which empties
// `openclipTabs`. The tab's session rule survives, so it's the real record.
async function isAppTab(tabId) {
  if (tabId == null) return false;
  if (openclipTabs.has(tabId)) return true;
  const rules = await chrome.declarativeNetRequest.getSessionRules().catch(() => []);
  const ok = rules.some((r) => r.id === ruleIds(tabId)[0]);
  if (ok) openclipTabs.add(tabId);
  return ok;
}

// Some sites send pictures without a proper type; recognise them by their first bytes.
function sniffImage(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0x47 && buf[1] === 0x49) return 'image/gif';
  if (buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'image/webp';
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return 'image/avif';
  return '';
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabId = sender.tab?.id;
  if (msg?.type === 'openclip-register' && tabId != null) {
    allowGoogleFrames(tabId).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e) }));
    return true;
  }
  if (msg?.type === 'openclip-is-app-tab') {
    isAppTab(tabId).then((ok) => reply({ ok: ok && sender.frameId !== 0 }));
    return true;
  }
  if (msg?.type === 'openclip-fetch-text' && typeof msg.url === 'string') {
    (async () => {
      if (!(await isAppTab(tabId)) || !/^https:\/\//.test(msg.url)) { reply({ ok: false, error: 'not allowed' }); return; }
      try {
        const res = await fetch(msg.url, { credentials: 'omit' });
        const text = await res.text();
        reply(res.ok ? { ok: true, text: text.slice(0, 5_000_000) } : { ok: false, error: `HTTP ${res.status}` });
      } catch (e) { reply({ ok: false, error: String(e?.message || e) }); }
    })();
    return true;
  }
  if (msg?.type !== 'openclip-fetch' || typeof msg.url !== 'string') return false;
  (async () => {
    if (!(await isAppTab(tabId))) { reply({ ok: false, error: 'not an OpenClip tab' }); return; }
    try {
      const res = await fetch(msg.url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      const type = (res.headers.get('content-type') || '').split(';')[0];
      const mime = type.startsWith('image/') ? type : sniffImage(buf);
      if (!mime) throw new Error('not an image');
      if (buf.length > 25 * 1024 * 1024) throw new Error('too big');
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      reply({ ok: true, mime, b64: btoa(bin) });
    } catch (e) {
      reply({ ok: false, error: String(e?.message || e) });
    }
  })();
  return true;
});
