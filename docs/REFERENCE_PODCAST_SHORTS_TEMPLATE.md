# Reference analysis: "Podcast Shorts (Julian Dorey style)" premade template

Source: 4 reference shorts ("Comment James for the episode" ×3, "Comment SEAL for the episode"),
analysed frame by frame (24 fps), plus audio spectrum and loudness. Goal: a premade template whose
output matches them.

## 1. Technical spec of the references

| | Value |
|---|---|
| Canvas | 9:16. Downloads are 720×1280; masters are surely 1080×1920 |
| Frame rate | 24 fps (filmic, not 30) |
| Length | 50–61 s |
| Loudness | **−14 LUFS integrated**, true peak −3.4 to −4.8 dBTP, **LRA ≈ 1 LU** (heavily compressed/limited) |
| Silences | **None.** Not a single gap quieter than −45 dB for 0.25 s in any video: every pause and breath is cut |
| Visual change rate | 50–90 visual changes per minute (a new shot or cutaway roughly every 0.6–1.2 s) |

## 2. Structure (the same in all 4)

1. **Hook card (first 3.5–7 s, i.e. the first sentence or two).**
2. **Card grows into full screen** (one smooth ~0.6 s move).
3. **Body:** full-screen 9:16 talking heads intercut very fast with B-roll and the listener's reactions.
4. **Ending:** no end card and no CTA in the video. It stops on the last word, so it loops. The CTA ("Comment JAMES…") lives in the post caption, not the video.

## 3. Every element, in detail

### 3.1 Hook card
- **Background:** pure black.
- **Headline:** two lines, centred, at about y 14–23 % of the height.
  - **Font:** heavy condensed grotesque (Helvetica Neue Condensed Bold / Anton / Oswald class).
  - **Line 1:** white, about 34 px at 720 w. Mixed weight: CAPS words heavier ("No **ILLUMINATI**. No **MASTER** Plan.").
  - **Line 2:** pure red (#FF1A1A-ish), bigger (about 46 px): "Just **INCENTIVES**." / "Move on Trump" / "Taliban Story".
  - It's a written headline (a title), not the spoken words.
- **Video card:**
  - **Shape and position:** rounded rectangle, nearly square (≈ 680×665 at 720 w, about 94 % of the width). x 20–700, y ≈ 24–76 %. Corner radius about 70 px (≈ 10 % of the card width).
  - **Content:** the speaker footage, centre-cropped to the card. B-roll cutaways also play inside the card during the hook, in colour or graded black and white.
- **Captions** sit inside the card near its bottom (≈ 85 % of the card height), with the watermark name under them.
- **"Episode #498":** grey (#8a8a8a), bold, about 13 px, centred just under the card (y ≈ 80 %).
- **The card is never static.** Its contents cut and zoom like the body does.

### 3.2 Card → full screen
- The card scales up continuously, keeping its rounded corners until they leave the frame. Its aspect goes from square to 9:16 while the headline slides up and off the top, in about 0.5–0.7 s with ease-in-out.
- It's a "zoom out of the card into the video", not a cut. It happens on a sentence boundary.

### 3.3 Captions (the signature look)
- **Content:**
  - 1–4 words per caption page (mostly 2–3), one line only, never two lines.
  - Pages change every ≈ 0.3–0.8 s.
  - Exact spoken words, lowercase as spoken (sentence case, no forced caps).
  - Censoring with symbols: "dr*gs".
- **Font:** heavy condensed sans (Anton / Oswald Bold / Impact class), tight tracking.
- **Size:** small. Cap height ≈ 2.7 % of the frame height (≈ 35 px at 720 w, about 52 px at 1080 w).
- **Colour logic (karaoke fill):**
  - Each page appears in **white**, then a **red fill sweeps left→right in time with the speech**.
  - The sweep moves at sub-letter precision (a letter can be half red, half white), so it's a continuous wipe by time, not word swaps.
  - When the page is fully spoken, it's fully red.
- **Styling:** no outline box. A soft dark drop shadow/glow under the letters (black, blur ≈ 4–6 px, slight y offset) keeps them readable on any background.
- **Entrance:** each new page pops in over 2–3 frames with motion blur and a small scale/position settle (a blur-pop). No exit animation: the next page replaces it.
- **Position:** horizontally centred, vertical centre ≈ 54–56 % of the height. In tight close-ups this often sits on the chin or mouth. The reference doesn't avoid faces.
- **Name watermark:**
  - "JULIAN DOREY" directly under every caption, centred.
  - Uppercase, heavy (Arial Black class), light grey (#cfcfcf), about 60–70 % opacity, with a soft shadow, about 55 % of the caption size.
  - It travels with the caption block (inside the card during the hook, on the frame later).
- **"Episode #NNN":** a second fixed grey label, always shown, low on the frame (y ≈ 80 % in the card, ≈ 76–80 % full screen).

### 3.4 Talking-head treatment
- **Framing:**
  - Full-screen 9:16 crops from horizontal podcast cameras, always tight (head and shoulders).
  - Often an extreme close-up: eyes-to-chin filling the frame, about 2× punch-in.
- **Multi-camera:** the guest has at least 2 angles (a wide with the mic and shirt logo, and an extreme close-up). The edit alternates between them.
  - **Hard punch-ins mid-sentence on emphasis words** (medium → extreme close-up on "don't see").
- **Reaction cutaways:** frequent short cuts (0.5–1.5 s) to the host listening (hand on chin, nodding) while the guest keeps talking. They come every 4–8 s.
- **Slow push-in** inside many shots (a continuous ~3–6 % scale drift).
- **Whip/motion-blur transitions** between some speaker angles: 2–3 frames of directional motion blur on the cut.
- Hard cuts are the default between speaker shots.

### 3.5 B-roll (about 35–60 % of screen time)
- **Rhythm:** one cutaway per spoken noun or idea, usually 0.6–1.5 s each, often 2–4 in a row, each matching the exact word ("big pharma" → pill, "funded by" → cash, "the CEO" → Pfizer HQ, "Iran" → map).
- **Kinds of B-roll** (all full-screen 9:16, cover-cropped):
  1. **Film/TV clips** that match the idea (Wolf of Wall Street, Gatsby, The Big Short, Good Will Hunting…).
  2. **News/archival footage** of the people named (rallies, press events).
  3. **Stock footage** (cash, labs, CCTV, landscapes).
  4. **AI-generated images, animated** (image-to-video): faceless suits with a glowing $, burning eyes, an Illuminati pyramid, the earth on fire. None are static.
  5. **Screenshots:**
     - A recreated **X/Twitter post** on white (avatar, name, verified tick, handle, date, body).
     - It fades up from white; the "camera" then zooms about 2.5× into the text and pans along the lines.
     - A **yellow highlighter sweeps across the exact phrases as they're spoken**.
  6. **Animated maps:** a dark grey map, the country filled red, location dots with soft pulses and labels (FORDOW, NATANZ, ISFAHAN), and a big country name.
  7. **Logos and composites** (the OpenAI logo over the person, with a dissolve).
  8. **Horizontal photos on a white radial vignette:** a 16:9 photo centred, with the rest of the 9:16 frame a white-to-grey radial glow.
  9. **Kinetic background word:** a huge word ("ROBE…") set behind the subject or object.
  10. **Tracking or HUD overlays** on stock: a dashed target box and arrow on CCTV-style green night-vision footage.
- **Grading:** some cutaways are pushed black-and-white or tinted (gold, green night vision, high-key white) to match the mood.

### 3.6 Transitions (into and out of B-roll)
- **Default:** hard cut.
- **Ink-bleed reveal (the signature one):**
  - The incoming shot first appears washed-out or inverted (high-key white or negative).
  - Then an organic **ink/paint splatter mask** grows from one side and uncovers the normal image (10–12 frames, ≈ 0.45 s).
  - Feathered, painterly edges. The reveal colour can be white or black.
  - It's used about every 5–10 s.
- **Whip blur** (directional motion blur, 2–3 frames).
- **Fade through white** into and out of screenshots.
- **Dissolve** for logo composites.

### 3.7 Audio
- **Voice:** heavily processed for social: compressed or limited to −14 LUFS with ≈ 1 LU range, so every word is equally loud.
- **Pacing:** every silence and breath is removed (zero gaps ≥ 0.25 s).
- **Music:** a **continuous low music bed** under the whole clip. Steady tonal lines at about 180/300/800/1100 Hz persist through the speech: a dark, cinematic, ambient/drone bed, mixed far under the voice.
- **SFX:** possibly subtle whooshes or impacts on transitions. Broadband streaks line up with some cuts, but they're hard to separate from consonants at this bitrate, so this isn't confirmed.

## 4. What OpenClip already has (reuse)
- Boxed layout (box_width, box_height, box_y, box_radius), black or colour frame backgrounds.
- A two-colour title (per-word title colours), title shown for N seconds (`show_seconds`).
- Caption pages (`words_per_page`), reveal by word, `active_style: 'fill'`, karaoke look, shadow controls, keyword colour, entrances: pop, blur, zoom.
- Censoring (dr*gs) and bleep; silence and filler removal (natural or tight); loudness normalise; clean speech.
- Auto zoom (1.08/1.16 punch-ins, 0.12 s ramp), face tracking (smart, largest, active speaker), auto split.
- B-roll: up to 3 rows, full-screen or boxed placements, crop, transitions (fade, cut, slide, zoom, wipe, pop), Google image search, library, Pexels/Pixabay keys, LLM-picked terms.
- Music tracks, the SFX library with sync points, logo overlay, per-clip templates.

## 5. Features to add (to reach the same quality)

### Must-have (the look doesn't exist without these)
1. **Hook card layout + "card grows to full screen" transition.**
   - The boxed layout limited to the first sentence(s) (auto: the length of the hook line), with a headline above.
   - Then an animated grow from the card rectangle to full frame (corner radius → 0, aspect square → 9:16, headline slides up and off) over ≈ 0.6 s, in both preview and export.
2. **Hook headline generator + two-tone headline style.**
   - The AI writes a short 2-line clickbait headline (≤ 6 words per line; line 2 is the payoff).
   - Line 1 white with heavier CAPS words, line 2 red and bigger, heavy condensed font, editable.
3. **True karaoke wipe captions.**
   - Each page starts white and a red fill sweeps continuously left→right at sub-letter precision, driven by word timings (interpolated inside each word).
   - We have 'fill', but it needs to be a smooth time-based wipe per character, plus the soft drop-shadow look (no box, no stroke), with 1–3 words per page and one line.
4. **Caption "blur-pop" entrance:** 2–3 frames of motion blur plus a scale settle, then still.
5. **Name watermark under captions + fixed "Episode #N" label.**
   - Two template text layers: one locked under the caption block (follows it into and out of the card), one fixed near the bottom.
   - Both grey, semi-transparent, heavy font, and both editable (name, episode number).
6. **Multi-angle talking head + automatic punch-ins.**
   - Alternate between a wide crop and an extreme close-up of the same speaker (≈ 1.0× / 1.9×).
   - Hard punch-in on emphasis words or sentence boundaries, slow push-in inside shots.
   - Our auto zoom (max 1.16×) needs a stronger "editorial punch" mode.
7. **Reaction cutaways.** Detect the listener (the non-speaking face from active-speaker detection) and cut to them for 0.5–1.5 s every 4–8 s while the speaker keeps talking (audio unchanged).
8. **Dense, word-synced B-roll engine.**
   - Plan a cutaway per key noun or idea (≈ 0.6–1.5 s each, 35–60 % coverage), timed to the exact word.
   - Auto-fill it from free sources (Pexels/Pixabay video, Google images via the helper, the user's library). Clips from movies or news are the user's own uploads.
9. **Ink-bleed transition:** an organic paint/ink mask reveal from a washed-out or inverted state to normal (≈ 0.45 s), white or black ink, random direction. Needs a mask texture set (animated ink alphas, own or CC0) usable in both preview and export.
10. **Audio finish for social:**
    - "Shorts loudness": compress, limit and normalise to −14 LUFS, ≈ 1 LU range.
    - "No gaps": silence cutting tight enough to leave no pause ≥ 0.25 s, with breaths removed.
    - Plus an automatic **dark cinematic music bed** under the voice (needs a bundled CC0 or royalty-free bed library and auto ducking).

### Should-have (the "premium" scenes)
11. **Tweet/X post scene generator:**
    - Recreate a post (avatar, name, verified tick, handle, date, text) as a vector card on white.
    - Fade in from white, slow 2.5× zoom and pan across the text, and a **yellow highlighter that sweeps the phrases as they're spoken**.
    - The text comes from the user (paste) or the transcript.
12. **Animated map scene:** a dark styled map, the target country filled red, pulsing location dots with labels and a big name label, driven by places mentioned in the transcript. Needs bundled, simplified CC0 map shapes (e.g. Natural Earth).
13. **Horizontal-photo-on-vignette placement:** a new B-roll placement that shows a 16:9 image centred over a white/grey radial gradient (or a blurred copy).
14. **Animated stills (Ken Burns +):** every still image gets motion (zoom, pan, or a parallax pseudo-3D split), so nothing is static. Optional AI image-to-video for users with a key.
15. **Whip-blur and fade-through-white transitions** (directional motion blur 2–3 frames; white dip).
16. **B-roll grading per piece:** black and white, high-key white, gold tint, green night-vision.
17. **Kinetic background word:** a huge word behind the subject (needs person or object segmentation for "behind").
18. **HUD/tracking overlay** (dashed target box + arrow) on chosen B-roll.

### Nice-to-have
19. 24 fps export option (filmic cadence) and 1080×1920 high-bitrate master.
20. Auto "loop ending": end on the last word with no fade, and no end card for this template.
21. An AI "hook first" re-order: pull the strongest line to the start, like these do.
22. Transition SFX (soft whoosh on ink or whip transitions) using the new SFX library, off by default.

## 6. Notes
- The reference puts captions over chins and mouths in close-ups. Matching it exactly means the same; an option can keep them off faces instead.
- Film and news clips in the references are copyrighted. The template should rely on the user's own B-roll plus free sources; OpenClip can't ship or fetch movie footage.
