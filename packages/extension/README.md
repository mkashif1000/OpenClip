# OpenClip helper (browser extension)

Shows Google Images **inside** OpenClip's B-roll picker. Press and hold any
picture and it goes straight into the clip's B-roll moment.

Why an extension: google.com tells browsers not to show it inside other
websites (`X-Frame-Options: SAMEORIGIN`), and a website can't change that.
An extension can, and this one does it **only inside OpenClip tabs**: a page
that identifies itself as OpenClip (`<meta name="openclip-app">`) registers
its tab, and only Google frames inside that tab lose the header (a session
rule scoped to the tab id, removed when the tab closes). Every other site and
every normal Google tab is untouched.

What it can do:
- remove `X-Frame-Options` from Google frames inside OpenClip tabs;
- inside that frame, notice a press-and-hold on a picture, download that
  picture and pass it to OpenClip in the same tab;
- fetch free-photo search results and pictures for OpenClip when the
  browser would block them (other sites' CORS rules), without cookies.

It stores nothing and sends nothing anywhere else.

## Install (Chrome or Edge, desktop)

1. Download or clone OpenClip and find the `packages/extension` folder.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the `packages/extension` folder.
5. Reload OpenClip. The B-roll picture picker now shows a **Google** tab.

## Install (Firefox, desktop)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `manifest.json` in the
   unzipped folder.
3. Open `about:addons` → OpenClip helper → **Permissions**, and allow
   access to all websites (Firefox asks for this separately).
4. Reload OpenClip.

Firefox removes temporary add-ons when it restarts; repeat step 2 after a
restart (a signed version can be published for free on addons.mozilla.org).

Phones can't run extensions; there OpenClip opens Google in a new tab and you
paste or share the picture back.
