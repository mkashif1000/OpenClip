# OpenClip

A free, open-source alternative to OpusClip. Turn long videos (podcasts, interviews, streams, lectures) into vertical short clips with animated captions, titles, B-roll, layouts and silence removal — **entirely in your browser**. No account, no uploads, no watermark, no limits.

![Platform](https://img.shields.io/badge/runs%20in-the%20browser-green) ![License](https://img.shields.io/badge/license-MIT-lightgrey)

---

## ✨ What it does

| | |
|---|---|
| **Find viral clips** | Copy one prompt into any free chatbot (ChatGPT, Gemini, Claude, Grok, DeepSeek), paste the reply back — clips, titles, scores *and* B-roll search terms are loaded. Or find clips instantly on-device with no AI at all. |
| **Transcribe privately** | On-device Whisper (free, private) or your own AssemblyAI key. Existing SRT files work too. |
| **Animated captions** | 19 ready-made templates (karaoke, word pop, highlight box, one-word, minimal bar…) plus a full template editor. |
| **Auto B-roll** | Stock footage placed on the exact moments the AI suggested, from free Pexels / Pixabay. Search, swap, upload your own, drag to re-time. |
| **Silence & filler remover** | Cuts dead air, “um / uh”, stutters and optional “you know / I mean”. Natural or fast jump-cut pacing. The preview plays the cut version live. |
| **Edit each clip** | Trim on a timeline, cut words straight from the transcript, rewrite the title, change layout (fill, boxed, two speakers, screen + face, gameplay, splits). |
| **Speaker tracking** | On-device face tracking keeps the speaker centred; optional automatic split for two-person shots and screen shares. |
| **Branding** | Logo overlay and background music. |
| **Export** | 1080×1920 (or 720×1280 for 720p sources), H.264 + AAC, rendered with WebCodecs in a background worker. |

Works on desktop and on phones. Chrome or Edge recommended (WebCodecs + OPFS); other browsers are untested.

---

## 🚀 Run it

You need **Node.js 20+**. Nothing else — FFmpeg runs inside the browser.

```bash
git clone https://github.com/mkashif1000/OpenClip.git
cd OpenClip
npm install
npm run dev
```

Open http://localhost:5173. On Windows you can just double-click **`run.bat`**.

To build a static site you can host anywhere (Vercel / Netlify configs included):

```bash
npm run build
```

> The site must be served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` so FFmpeg can use multiple threads. The dev server, `vite preview`, `vercel.json` and `netlify.toml` already set them.

---

## 🧭 Using it

The default **Quick** workspace walks you through six steps:

1. **Upload** a long video (it is stored in your browser, never uploaded).
2. **Transcript** — one click with on-device Whisper, or upload an SRT.
3. **Find clips** — copy the prompt into a free chatbot and paste its reply, or use the instant on-device finder.
4. **Style** — pick a caption template; optionally add a logo and music.
5. **Edit** — trim, fix titles, remove silences, add B-roll, change layout. Optional.
6. **Export** — render and download.

**Advanced** mode exposes the same tools as tabs (Import · Edit · Templates · Export) plus a project sidebar, per-clip templates and backups.

### Free API keys (optional)

Open **Settings** (gear icon):

- **Pexels** and/or **Pixabay** — free keys for stock B-roll.
- **AssemblyAI** — optional cloud transcription.

Keys are stored only in your browser and sent only to their provider.

---

## 📥 Clip JSON format

The chatbot prompt asks for this; you can also write it by hand and import it:

```json
[
  {
    "start": "04:36",
    "end": "05:04",
    "title": "The most shocking revelation",
    "score": 95,
    "reason": "Bold claim in the first sentence",
    "broll": [
      { "at": "04:44", "query": "stock market chart" },
      { "at": "04:55", "query": "person counting money" }
    ]
  }
]
```

Times can be `MM:SS`, `HH:MM:SS` or seconds. `broll` is optional.

---

## 🛠 Tech

Monorepo (npm workspaces):

| Package | Stack |
|---|---|
| `packages/frontend` | React 19, Vite, Tailwind CSS v4, Zustand, Remotion Player (preview), WebCodecs + mp4box (export), ffmpeg.wasm (audio/mux), Transformers.js Whisper, MediaPipe face detection |
| `packages/shared` | Remotion compositions and the shared caption/title renderer used by both preview and export, so what you see is what you get |

Media lives in the browser's Origin Private File System; project data in IndexedDB.

### Tests

```bash
npx playwright install chromium   # once
npm run test:visual
```

---

## 🐛 Troubleshooting

- **“Browser storage is full”** — delete old projects (Advanced mode → sidebar), or use *Storage Usage* to see what is taking space.
- **Export is slow** — exports run on your device. Close other heavy tabs; very long clips on older laptops can take a few minutes. The tab must stay open.
- **B-roll button is disabled** — add a free Pexels or Pixabay key in Settings.
- **No word-perfect cuts** — the silence remover works from SRT timing, but an AI transcript (Transcript step) gives word-level accuracy.

---

## 📜 License

MIT
