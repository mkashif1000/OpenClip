# OpenClip — handoff for the next engineer / AI

Last updated: 2026-11-26. Read this whole file before changing anything.

This document describes the state of the OpenClip codebase after a long
working session, everything that was built, how to run and test it, the
traps found along the way, and what is still open. File paths are relative to
the repository root (this worktree: `.claude/worktrees/opusclip-alternative-cleanup-f3d3aa`,
branch `claude/opusclip-alternative-cleanup-f3d3aa`, main branch `main`).

---

## 1. What OpenClip is, and the rules the owner works by

**Product:** a completely free, open-source, in-browser alternative to
OpusClip. You drop in a long recording (podcast, stream, lecture — the main
use case is **3-hour+ videos on low-end laptops**), get a transcript, find
the best moments with AI, polish each clip (captions, title, layout, B-roll,
sound effects, cuts), and export vertical clips. Everything runs in the
browser; nothing is uploaded to a server.

**Hard rules (do not break):**

1. **Free to run and use.** No paid servers, no paid APIs. Optional,
   user-supplied keys only (OpenRouter free models, Pexels/Pixabay,
   AssemblyAI, a Google OAuth client ID for Drive).
2. **Never hard-code, store or use anyone's API key.** The owner once pasted
   an OpenRouter key into the chat; it must never appear in code, tests,
   commits or docs. Users paste their own key in Settings → AI chat.
3. **Commit only when the owner asks.** Nothing has been committed since
   `9023e71` (see §10). Do not push.
4. **Never commit the sample media** derived from third-party podcast
   footage: `packages/frontend/public/samples/demos/`,
   `packages/frontend/public/samples/twoshot.jpg` (and the other sample
   .mp4/.jpg files). `.gitignore` already excludes `*.mp4`; check `git
   status` before any commit and leave those untracked.
5. **Privacy:** keep user data local. Don't send personal info to services.
6. **Low-end laptops matter.** Measure performance with CPU throttling
   (§4.4) and test with long videos (§4.5).
7. **UI copy:** plain words, short, no jargon. The owner dislikes star /
   sparkle icons — **do not use Star or Sparkle icons anywhere**.
8. **Phones:** layouts must work at 390 px wide.

**How the owner works:** sends long lists of feature requests and bug
reports with screenshots, often mid-task. Expects: a plan first for long
lists, then implementation; things verified (screenshots/tests), honest
reporting of what was and wasn't verified; questions only when genuinely
needed. The owner tests in **Firefox** (main) and Chrome, on Windows.

---

## 2. Repository layout and stack

```
packages/
  frontend/        React 19 + Vite + Tailwind v4 + Zustand app (the product)
    src/components/  UI, by area (tabs/, edit/, import/, studio/, broll/, …)
    src/services/    non-UI logic (rendering, ffmpeg, whisper, OPFS, AI…)
    src/stores/      Zustand stores (project, clips, styles, processing, settings, ui…)
    src/lib/         small pure helpers (many unit-tested)
    src/data/        templates, caption looks, title looks
    tests/           Playwright specs + harness pages; tests/unit/*.cjs node tests
    public/          static files (google-auth.html, samples, models…)
  shared/          rendering code shared by preview and export
    src/rendering/   canvas drawing (captions, titles, B-roll fx, fonts, scaling)
    src/compositions/ Remotion compositions used by the live preview
    src/utils/       clip-loader (parses AI JSON replies), time utils
  extension/       "OpenClip helper" browser extension (Chrome, Edge, Firefox)
docs/              design notes (this file, rendering.md, performance-plan.md…)
run.bat            Windows launcher (builds the fast version, serves it)
playwright.config.ts
```

Key tech:
- **Preview:** Remotion Player (`components/player/RemotionPreview.tsx`
  → `shared/src/compositions/*`). Captions/titles are drawn on a canvas
  overlay (`CanvasOverlay`) by the **same** code the export uses.
- **Export:** WebCodecs worker pipeline (`services/renderService.ts` →
  `services/encodeCore.ts` / `renderWorker.ts`, frames drawn by
  `services/canvasRenderer.ts`), audio via ffmpeg.wasm
  (`services/ffmpegService.ts`). Preview/export parity is a core design rule
  (`docs/rendering.md`).
- **Storage:** IndexedDB (`services/db.ts`) for projects/clips/templates;
  OPFS (`services/opfs.ts`) for media files.
- **Transcription:** Whisper in the browser (transformers.js,
  `services/whisperService.ts`) or AssemblyAI with the user's key.
- **AI clip finding:** copy-paste prompt into any chatbot, or one click
  with a free OpenRouter key (`services/openRouter.ts`, `lib/clipPrompt.ts`,
  `components/import/AiClipsGenerator.tsx`).

---

## 3. How to run

- **Owner's way:** `run.bat` at the repo root. It now **builds the
  production version** (only when source files are newer than
  `packages/frontend/dist/index.html`) and serves it with `vite preview`
  on <http://localhost:5173>. `run.bat dev` starts the developer server
  instead. Reason: the dev server runs React's debug mode, 2–4× slower;
  the owner's "editor lags" reports were largely caused by that.
- **Developer server:** `npm run dev` (root) → Vite on 5173 (the agent
  sessions used a preview server named `openclip` on port 5181, see
  `.claude/launch.json`).
- **Build:** `cd packages/frontend && npx tsc -b && npx vite build`.
- The dev and preview servers send `Cross-Origin-Opener-Policy: same-origin`
  and `Cross-Origin-Embedder-Policy: require-corp` (needed for
  SharedArrayBuffer / ffmpeg.wasm). This affects iframes and cross-origin
  images: use `crossOrigin="anonymous"` on `<img>` from other sites.

---

## 4. Testing (read §4.6 — there is a nasty trap)

### 4.1 Type check and unit tests
```
cd packages/frontend && npx tsc -b
node --test packages/frontend/tests/unit/*.cjs      # from the repo root; 39 pass
```
Unit tests load TypeScript files through `ts.transpileModule` in a VM
(`tests/unit/features.cjs`, `auto-split.cjs`). A file under test may only
`require` dependencies the test passes in; adding an import to a tested
module (e.g. `autoSplitAnalyzer.ts`) breaks its tests unless you pass it
in (that's why `analysisStride` is an option, not an import).

### 4.2 Playwright
```
PLAYWRIGHT_CHANNEL=msedge npx playwright test --grep-invert "preview matches export"
```
(from the repo root; 31 pass, 1 optional test skipped). Only Edge is
installed for Playwright on this machine (no bundled Chromium/Firefox).
The config starts its own dev server on port 5179. Harness pages live in
`packages/frontend/tests/*.html|tsx` (`template-editor`, `import-template`,
`render-parity`, `auto-split`).

### 4.3 Ad-hoc scripts used during the session
Scratch scripts (in the agent's temp scratchpad, not in the repo) used
Playwright with a **persistent Edge profile** so projects persist between
runs:
```js
const ctx = await chromium.launchPersistentContext(PROFILE_DIR, { channel: 'msedge', viewport: {...} });
```
To reach app modules from `page.evaluate` in the **dev** server, import
the module URL already loaded by the page (Vite appends `?t=` after HMR,
and importing the bare path gives you a second, different store instance):
```js
const mod = async (name) => { const url = performance.getEntriesByType('resource').map(e => e.name).filter(n => n.includes(name)).pop(); return import(url ?? '/src/' + name); };
```
Test projects used: `talk-one`/`talk-two` (20 s spoken test video),
`twoshot` (8 s two-person sample), `three-hours` (3 h synthetic test video,
317 MB and 2 GB versions generated with ffmpeg `testsrc2`).

### 4.4 Measuring smoothness (low-end laptop simulation)
Use CDP: `await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 })`,
record `requestAnimationFrame` deltas and `PerformanceObserver('longtask')`.
Profile with `Profiler.start/stop` and aggregate self/inclusive time.
**Always measure the production build** (`vite preview`) for real numbers;
the dev build is dominated by React's `jsxDEV`.

Last results (production build, 6× slower CPU): playback 59–60 fps, scrub
53 fps, typing a title 57 fps, almost no long tasks.

### 4.5 Long videos (verified)
- 2 GB / 3 h file: imported in 37 s with ~18 MB JS heap (OPFS copy streams
  Blob slices; before the fix it peaked at 421 MB).
- Linked files (Chrome/Edge picker or drag-drop with a file handle, ≥
  512 MB): no copy at all — the original file is read in place (`opfs.ts`
  "Linked files"). 600 MB "import" took 3 ms in the test.
- Audio near 2:45:00: 10 min of PCM in 12 s; a 30 s 1080p clip from 2:45:00
  rendered in 37.6 s with peak heap 83 MB.

### 4.6 ⚠ Trap: the dev server can serve stale shared files
During the session the long-running Vite dev server kept serving **old
versions of some `packages/shared/src/...` files** (e.g. `VideoLayer.tsx`,
`ClipComposition.tsx`) even after edits, while other shared files updated.
Symptom: a change "doesn't work" in the browser although the code is right.
Check with `curl http://localhost:<port>/@fs/<absolute path>/File.tsx` and
**restart the dev server** when shared files change. Playwright's own server
(5179) and production builds are unaffected.

---

## 5. Architecture notes you need

- **Templates — one template per project.** `lib/applyTemplate.ts`
  applies a premade or saved template to the project styles and every clip
  (and remembers it for new projects, localStorage
  `openclip_default_template`). Per-clip template assignments
  (`stores/clipTemplateStore.ts`) are **no longer used**: the export used to
  render per-clip templates while previews showed the project template,
  which made titles look different between tabs. `processingStore` now
  clears assignments at render start. Template pickers everywhere use
  `components/templates/TemplateGallery.tsx` (cards; `TemplateGalleryModal`
  in Export; full-width gallery box in Import). `saveCurrentAsTemplate()`
  backs the "Save as template" bar in the Templates tab
  (`components/tabs/StyleTab.tsx`).
- **Shared renderer scaling:** sizes are authored for a 1080-tall frame
  (`STYLE_REFERENCE_HEIGHT`), scaled in `shared/src/rendering/scale.ts`.
  Caption looks `data/captionLooks.ts` (×0.72), title looks
  `data/titleLooks.ts` (×0.66). Single-weight fonts are never faux-bolded
  (`isSingleWeightFont`).
- **Title position:** `position_y` is the box **centre** (%). Defaults are
  20 % (`DEFAULT_TITLE_STYLE`, title looks). `drawTitleOverlay`
  (`shared/src/rendering/overlays.ts`) clamps the box between 12.5 % and
  80 % of the height on vertical videos so long titles never go under app
  bars.
- **Playhead:** lives outside React state (`lib/playhead.tsx`). Components
  must **subscribe and update the DOM directly** for per-tick UI
  (timeline needle `ClipTimeline.tsx`, active transcript word
  `TranscriptEditor.tsx`). Never wrap big components in `LivePlayhead` — that
  re-render-per-tick was the main source of Edit-tab lag. `BrollPanel`
  takes `getPlayhead()` instead of a live value.
- **Text inputs that commit to stores** use `lib/useDraft.ts` (local state,
  saves after 300 ms pause / blur) — keyed by clip id at the call site so a
  pending value never lands on another clip.
- **Accordion settings:** `components/studio/controls.tsx` `Section`
  behaves like an accordion among siblings (first open, opening one closes
  others).
- **Resizable side panels:** `lib/useSidePanelWidth.tsx` (Templates tab);
  Edit tab has the same logic inline (`EditTab.tsx`, `sideW`). Widths in
  localStorage.
- **B-roll data:** `ClipEdits.brolls: ClipBroll[]` (`types/index.ts`):
  `startSec/endSec` (absolute source seconds), `fileId` (OPFS id; library
  items use `lib_…` ids shared across projects), `kind`, `transition`,
  `placement` (box, fractions), `crop` (fractions of the source, new).
  Pieces **never overlap**: `lib/brollTimeline.ts insertBroll()` trims/replaces
  on insert; `ClipTimeline` clamps drag/resize at neighbours; `BrollPanel`
  tidies legacy overlaps once per clip.
- **B-roll crop:** preview `shared/src/compositions/BrollLayer.tsx` (sizes
  media from natural dimensions); export `services/encodeCore.ts`
  (`cropper()` for video frames, cropped `ImageBitmap` for photos, crop in
  boxed pre-decode). UI `components/broll/BrollCropModal.tsx` (opened from
  the selected B-roll item's "Crop" button in `BrollPanel`).
- **Full-frame framing:** `ClipEdits.frameFocus` (manual, 0–1) and
  `ClipEdits.autoFocus` (median face centre from 6 sampled frames,
  `services/frameFocus.ts`, computed once per clip in `EditTab` when the
  face model is downloaded). Preview: `RemotionPreview` → `videoPosition`
  (object-position via `objectPositionFor`). Export: manual focus replaces
  face tracking with a constant centre (`processingStore`); otherwise the
  export still tracks the face per frame (`faceTracker.ts`). UI:
  `FramingControl` in `EditTab.tsx` (Layout tool, Fill layout only).
- **Render pipeline guards:** `renderService.onRenderCancel()` lets the
  pre-render steps (face tracking, auto B-roll) stop on Cancel; clips left
  "processing" are reset to "pending"; Export list shows % and time left in
  every phase. Auto-split face verification (`autoSplitAnalyzer.ts`) runs
  full detection only every `analysisStride` frames (≈5/s, 3/s on low tier)
  plus on hard cuts — it used to run on every frame on the main thread and
  froze renders.
- **Settings keys** (`stores/settingsStore.ts`): localStorage only:
  AssemblyAI, Pexels, Pixabay, OpenRouter key + model, Google client ID.

---

## 6. Feature inventory (what exists now, where)

### Import
- `components/tabs/ImportTab.tsx`, `components/import/*`, CSS
  `components/import/advanced-import.css` ("Ready layout v5": left column
  and preview box equal height; template gallery full width below; an open
  step takes the full row).
- **Multiple videos:** drop/pick several → one project each + queue
  (`services/batchImport.ts`, `components/import/BatchQueue.tsx`):
  transcribes one at a time (resumable, localStorage `openclip_batch_v1`),
  then finds clips automatically with an OpenRouter key.
  `services/transcribeProject.ts` is the shared transcription routine.
- **Find clips with AI** (`AiClipsGenerator.tsx`): first a choice "One
  click (free key, recommended)" vs "Copy and paste"; how-to for the free
  OpenRouter key; options folded in `OptionsBox`; long transcripts split
  into parts; retry with feedback; topics first; taste note; prompt asks
  for `questions` (comment starters) and B-roll cues.
- **Ask your video** (`components/import/AskVideo.tsx`): chat over the
  transcript; answers cite `[MM:SS–MM:SS]`; each range → "Make clip".
  Works with OpenRouter or copy-paste.
- **Google Drive import** (`services/googleDrive.ts`,
  `components/drive/DriveBrowser.tsx`, `public/google-auth.html`): OAuth
  implicit flow in a popup (no Google scripts — COEP blocks them), own
  Drive file browser, recursive folder import, "keep my B-roll library in
  this folder" + Sync. **Needs a Google OAuth client ID** (Settings →
  Stock footage → Google Drive, or `VITE_GOOGLE_CLIENT_ID`). Only tested
  with mocked responses; never against real Google.
- **Large files:** WORKERFS mounting for ffmpeg probe, `readForFallback`
  refuses >1 GB, linked files (§4.5), `LinkedVideoBanner` asks to re-allow
  access after a browser restart.

### Edit (`components/tabs/EditTab.tsx`)
- Tools: Transcript, Title, Layout, B-roll, Sounds, Cleanup. Side panel
  resizable (drag left edge).
- **Transcript editor** (`components/edit/TranscriptEditor.tsx`,
  `lib/transcriptEdit.ts`, `services/transcriptFix.ts`): click word = play
  from there; drag to select; Delete cuts / restores; Ctrl+Z undo; fixed
  38 px selection bar (Cut · Play · B-roll here · More: clip starts/ends
  here, fix word, copy); double-click to fix a misheard word (updates the
  word file + every clip's captions); "Clean up" menu: um/uh, filler words,
  stumbles (repeated words), long pauses (also clickable ⋯ marks), retakes,
  fix a word everywhere, mark speakers (A/B hidden by default). Playing
  word underlined via a CSS class toggled directly.
- **Opening (hook) check** (`components/edit/ClipCheckup.tsx`,
  `lib/clipCheckup.ts`): score, "Starts with: …", one problem per row with a
  one-click fix (start at sentence, skip filler/silence, start on stronger
  line, add text hook), editable text hook, "Other versions of this clip".
- **Sounds** (`components/edit/SfxPanel.tsx`, `lib/sfxSounds.ts`): 14
  synthesised sounds (no downloads), user uploads (OPFS `sfx_…`), placed at
  the playhead, volume, preview playback (`SfxPreviewPlayer`), mixed into
  the export (`renderService.ts`). Verified: exported audio louder exactly
  where a sound was placed.
- **Thumbnails** (`components/thumbnails/ThumbnailStudio.tsx`,
  `services/thumbnailStyle.ts`): one style for all clips (5 presets), per-clip
  frame override, download one or all (.zip). Opened from Edit
  ("Thumbnail") and Export ("Thumbnails").
- **Comment starters** (`CommentQuestions` in `EditTab.tsx`): from the clip
  prompt or written by OpenRouter; first one is added to copied captions.
- **Framing** for Fill layout (§5).

### B-roll (`components/edit/BrollPanel.tsx`, `components/broll/*`, `services/brollAuto.ts`)
- Private **B-roll library** (`services/brollLibrary.ts`,
  `components/broll/BrollLibrary.tsx`): OPFS, index
  `broll_library_index.json`; AI tagging with an OpenRouter vision model
  (batched); tags from file names and folder names; add files, **add a
  whole folder** (`webkitdirectory`, duplicates skipped), from Google Drive
  (recursive). Matching requires every query word or a distinctive
  (non-generic) word (`libraryFits`), so "man in suit" never picks a named
  person's photo.
- **Auto B-roll** works with no keys: library → stock video (Pexels/Pixabay
  key) → free photos (Openverse/Wikimedia, `services/imageSearch.ts`).
  Photo search caches results 3 days, cools down failing hosts, and falls
  back to the helper extension for CORS-blocked requests.
- **Picture popup** (`components/broll/SlotSearch.tsx`): Google Images
  inside the app (needs the helper extension), Back/Forward, suggested
  keywords each tied to its moment's time (✓ when filled), typed searches
  go at the playhead, stays open to fill several moments, paste/drop
  supported. The "Free photos" tab was removed at the owner's request.
- **Crop** per B-roll piece (§5).

### Templates tab (`components/tabs/StyleTab.tsx`, `components/studio/*`)
- Panels Templates / Captions / Title / Layout / Brand; accordion
  sections; "Save as template" bar; resizable side panel; safe area picker
  only under the preview (removed from Layout). Title "On screen": whole
  clip / 3 / 5 / 8 s / Custom (0.5–600 s).
- 10 premade templates `data/premadeTemplates.ts`; 41 caption looks;
  25 title looks.

### Export (`components/processing/ProcessingPanel.tsx`, `stores/processingStore.ts`)
- Template button → card popup (applies project-wide); per-clip music;
  thumbnails; progress % + time left; Cancel works.

### Settings
- Sections: Transcription, Stock footage (Pexels, Pixabay, Google Drive
  client ID), AI chat (OpenRouter key, ranked free-model picker), Storage
  (usage, cleanup; library counted separately), AI models, Privacy.

---

## 7. The OpenClip helper extension (`packages/extension/`)

Why: Google refuses to be framed (`X-Frame-Options: SAMEORIGIN`) and its
image API is closed to new users (shuts down Jan 2027), so a web page
cannot embed Google. The extension makes it possible **only inside
OpenClip tabs**.

Files: `manifest.json` (MV3, v1.5.0; `service_worker` + `scripts` for
Firefox; gecko id `openclip-helper@openclip.app`), `background.js`,
`openclip.js` (content script on all pages; acts only when the page has
`<meta name="openclip-app">`, sets `data-openclip-helper` on `<html>`,
relays fetch requests), `google.js` (runs in the Google frame), 
`welcome.html/js` (one-click "Allow" page — Firefox needs it), `README.md`.

How it works:
- OpenClip tab registers → background adds two **session DNR rules scoped
  to that tab id** (ids from `ruleIds(tabId)` — must stay < 2³¹; a bug
  with `tabId*2` overflowing broke everything once): Google sub-frames lose
  `X-Frame-Options` and get `CORP: cross-origin` + `COEP: require-corp`;
  every subresource in that tab gets `CORP: cross-origin`.
- `isAppTab()` checks the session rules, because the background script is
  put to sleep and loses in-memory state (this caused "site doesn't allow
  downloading" errors).
- `google.js`: posts `ready` to OpenClip; hover any picture → **"＋ Add to
  clip"** button (no press-and-hold any more); for a thumbnail it opens
  Google's side panel and takes the full-size image, falls back to the
  thumbnail; posts `adding` / `image` (base64) / `failed`; handles
  `back`/`forward` messages.
- Background fetches images/JSON without credentials, sniffs image types,
  max 25 MB.
- The app downloads the extension as a zip built from these files
  (`services/helperExtension.ts`, Vite `?raw` imports, files at the zip
  root). Bridge for CORS fetches: `services/helperBridge.ts` (needs helper
  ≥ 1.2).

Verified: in Edge with the downloaded zip — detected, CORS bridge works,
Google loads in the frame, downloads work after simulated sleep. The
"Add to clip" script was tested on a stand-in page (real Google shows a
robot check to automated browsers; do not try to bypass it). **Not
verified by the agent in Firefox** (no Firefox here); the owner confirmed
Google loads in their browser.

Open issue: **Firefox shows Google signed out** inside the popup because
Firefox's Total Cookie Protection partitions google.com cookies when
embedded in another site. Options: sign in once inside the popup (separate
cookie jar; Google may refuse embedded sign-in), or ship a desktop app
(Tauri) with a real webview. Do not silently weaken the user's browser
privacy settings.

---

## 8. Known issues, caveats, unverified things

- Firefox: helper permissions flow and sign-in state (§7) need owner
  testing; extension is a temporary add-on there (removed on restart).
- Google Drive: never tested against real Google (needs a client ID).
- Wikimedia Commons is unreachable from the owner's network (connection
  fails); Openverse anonymous API allows `page_size` ≤ 20 and rate-limits.
- Automatic Full-frame framing needs the face model downloaded (Settings →
  AI models); otherwise the preview stays centred (export still tracks
  faces if the model exists and face tracking is on).
- Preview of a cropped B-roll waits for media metadata (first frame may be
  uncropped).
- `ClipTimeline` timeline cursor was changed to a pointer over the source
  strip; owner reported cursor "glitches" on red cut parts — verify.
- Batch queue clip finding only runs with an OpenRouter key.
- The old `components/styles/*` editor files still exist; the Templates
  tab uses `components/studio/*`.

---

## 9. Requested but not done yet (backlog, in the owner's words where possible)

1. **Local model choices with pros/cons and hardware recommendations** —
   "research about the latest and best models available and add more
   choices… recommend which models to download according to the user's
   hardware". Research done (not implemented):
   - Speech: Whisper large-v3-turbo (best accuracy, needs WebGPU, ~1 GB
     q4), Whisper small/base (smaller, WASM ok), Moonshine tiny/base
     (English only, very fast, live captions), Parakeet TDT 0.6B v3
     (WebGPU, 25 languages, word timestamps). Default today: the app's
     existing Whisper model (`modelManager.SPEECH_MODEL`).
   - Translation: NLLB-200 distilled 600M (200 languages) vs Opus-MT pairs.
   - TTS: Kokoro (82M) vs existing voices.
   - Vision/captioning: SmolVLM-256M/500M, Florence-2 (unverified in
     browser).
   - Hardware detection: `navigator.gpu` (WebGPU), `deviceMemory`,
     `hardwareConcurrency`, `services/performanceProfile.ts` tiers.
   Implement as a model picker in Settings → AI models with "Recommended
   for this computer".
2. **Transcript accuracy** — better model choice (above); word-level
   alignment improvements.
3. **Desktop app wrapper** (Tauri) — only if the owner chooses it, for a
   real built-in Google browser without the extension and signed-in state.
4. Firefox signed-in Google in the popup (§7).
5. Publish the helper (Chrome Web Store $5 one-time / Edge and Firefox
   add-on stores free) so users don't need developer mode.
6. Owner's earlier ideas still open: comment-bait improvements are done;
   SFX auto-placement exists; "Descript features" — remaining ideas:
   overdub (TTS replace a word), studio sound is the "clean audio" export
   option already, eye contact (not feasible), scene/chapter markers.

---

## 10. Git state

- Branch `claude/opusclip-alternative-cleanup-f3d3aa`, last commit
  `9023e71` ("feat: caption style library, new Templates studio,
  OpenRouter option, smarter clip finding").
- ~100 modified and many new files are **uncommitted** (all work in §6–7).
  When the owner asks to commit: stage everything **except**
  `packages/frontend/public/samples/demos/`,
  `packages/frontend/public/samples/twoshot.jpg` and any other sample
  media; run tsc, unit and Playwright tests first.
- Commit message style: `feat: …` summary lines (see `git log`).

---

## 11. Quick orientation checklist for the next agent

1. Read §1 (rules), §4.6 (stale dev server), §5 (architecture rules).
2. `npm install` (if needed), `cd packages/frontend && npx tsc -b`.
3. `node --test packages/frontend/tests/unit/*.cjs` and the Playwright
   command in §4.2 — expect 39 unit tests and 31 Playwright passing.
4. Start the app (`run.bat` or `npm run dev`), open the Edit tab of a
   project with a transcript, and try the features in §6 before changing
   them.
5. Ask the owner which backlog item (§9) is next.
