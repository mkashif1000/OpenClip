# OpenClip UX redesign — research and plan

Branch: `ux-redesign` (merges into `main` only when the owner says it's finished).
Written 2026-11-28.

## 1. What the research found

### OpusClip (help centre, 24 articles read)
- **One page to start.** Paste a link or upload, then one **Create** button. On the same page:
  - a **Recipe**: what runs (clipping, captions, hook, B-roll, speech clean-up, aspect ratio, clip length, timeframe, prompt);
  - a **Brand Kit**: how it looks (logo, caption style, headline, layout per ratio, intro/outro, music).
  Both are set once, and the default is reused, so each new video is one click.
- **Results are a ranked list.** Each clip has a virality score (0–99) and buttons to edit, export, or like/dislike, plus "reprompt".
- **The editor is per clip.** Layout sits at the top (per segment), transcript editing is the main surface, and right-panel tabs are Brand / Captions / Hook / B-roll / Audio / Music. "Apply settings to all" lives right next to the control, so the editor never sends you to another page to change a default.
- **Progressive disclosure is done by toggles, not hidden menus.** Switch a feature on and its settings appear under it. The cost is shown before you commit.
- Sources: help.opus.pro articles how-to-use-recipes, how-do-recipes-and-brand-kit-work-together, how-to-use-brand-kit, apply-the-layouts, change-captions, ai-broll, add-music-to-your-clips, virality-score, get-clips-faq-1, what-changed-in-opusclip-4-0; also https://www.opus.pro/brand-templates

### Other tools
| Tool | Start | Before processing | Editing | Set once |
|---|---|---|---|---|
| Vizard | upload → "Get AI clips" | length, ratio, emojis, highlight, template | text-based editor + timeline | custom brand template applied to all clips |
| Submagic | pick template → upload/link | length, silence removal, zooms, B-roll, caption style | "no timeline to learn": delete transcript text; Style / Captions / Music tabs | templates (also from a sample video) |
| Klap | paste link → "Generate" | nothing; layout (split / screencast / gaming) is automatic | light editor | fonts, colours, logo |
| Captions | add media → style → "Create project" | style, prompt, ratio, effort ("Quick" default) | timeline + chat edits | saved styles |
| Descript | AI Tools → Create clips → Submit | number, length, layout, topic | script editing; timeline collapsed until opened | layouts/presets |
| CapCut | template or timeline | — | timeline-first | templates |

Sources: help.vizard.ai (what-are-clip-preferences, how-does-vizard-work), submagic.co + /features/magic-clips,
klap.app, captions.ai/help (ai-edit, export), help.descript.com (create-clips-from-your-content,
scene-editor-overview, timeline-overview), capcut.com/help; reviews: activepieces.com (best OpusClip alternatives
2026), jupitrr.com, reap.video (state of AI clipping 2026), castmagic.io, magichour.ai.

**Gaps:** Riverside's help centre refused automated reads and Munch moved domains (both unread). Submagic, Klap and the CapCut clip claims come from marketing pages, not docs. Vizard's 18 editor articles were not read.

### Patterns almost everyone shares
1. **One entry, one primary button.** Link or upload, then Get clips / Generate / Create.
2. **Few questions before processing:** length, shape, template. Everything else has a default.
3. **Clip count and choice are automatic.** Results come as a ranked list with a score.
4. **Each clip is its own little project**, edited mainly through its transcript. The timeline is secondary or collapsed.
5. **The look is set once** (template / brand kit / style) and reused for every clip and every new video.
6. **Settings appear next to what they change.** No "go to another page to change this".

## 2. What OpenClip does today (seen at 375, 768 and 1440 px)

What already works well:
- the ranked clip cards with a score;
- transcript editing with click-to-play;
- the template gallery with motion previews;
- a timeline that rivals the paid tools;
- everything is free and runs on the device.

### Must fix
1. **No single "get clips" action.** Import is three manual steps: add the video, press "Generate" for the transcript, then find clips in a third card. Every competitor does steps 2 and 3 behind one button.
2. **The header breaks on phone and tablet.** The settings gear drops onto its own row at 375 px and 768 px, so the tabs sit on a third line.
3. **Settings send you away.** Edit's Cleanup tool said "Automatic cleanup: off — Change in Templates" (the screenshot you rejected). Export also lists five option groups that are really part of the look. The same setting is reached from different places in different ways.

### Should fix
4. **The order of the tabs doesn't match the work.** Templates is step 3, after Edit, but it is the "set once, applies to every clip" step. The template picker also appears in four places: Import, Edit, Templates and Export.
5. **The Edit tab on a phone** shows the preview at full height, with the tools and timeline far below.
6. **Import keeps everything at the same weight** once clips exist: rank options, "Check again", Ask your video, the template gallery and three links. The main next step ("Edit clips") doesn't stand out enough.
7. **Export mixes clip picking, output settings and look settings** in one long page (1,380 px tall at desktop).

### Nice to have
8. Settings modal: the AssemblyAI referral line and key text are dense, and "Not configured" pills repeat.
9. Projects drawer: Backup / Restore / Storage / performance mode take more room than the project list on small screens.

## 3. Principles for the redesign

1. **One button to clips.** Video in, press "Get clips", come back to a ranked list. It must work with no AI key (copy-paste or Auto edit) and without anything downloaded beforehand. The on-device transcript model downloads as part of the run, with its size shown.
2. **Set once, change anywhere.** A setting is stored once (the template / project defaults). It is shown and editable everywhere it matters: Templates for every clip; the Edit tool for this clip, with "use for every clip". Nothing says "go to another tab to change this".
3. **Options are visible, not hidden in dropdowns** (owner's rule). Optional detail appears when its switch is on, like OpusClip's toggles.
4. **Phone first.** One header row, thumb-reachable primary actions, and no page wider than the screen.
5. **The UI layer only.** Store keys, `exportDefaults`, `LOOK_EXPORT_KEYS` and both render paths (preview and export) stay the same. Controls are shared components that can render in several places; they are not moved.

## 4. Stages (each is tested, committed locally and shown before the next)

1. **Shell and the "Get clips" journey**
   - one-row header on phone and tablet;
   - the tabs follow the work: Import → Templates → Edit → Export;
   - Import's subtitle and clip-finding steps become one "Get clips" card that shows the choices and runs both with one press;
   - the clips list is the clear next step.
2. **Edit:** each tool shows "This clip" first, then the same every-clip setting it changes, editable in place (Cleanup, Framing, caption extras, B-roll auto, cards). On a phone, the preview is smaller, with tools in a tab bar right under it.
3. **Templates = your brand kit:** gallery, then customise everything that shapes a clip in one place, including the clip options that Export shows today. Open question for the owner: should "Save as my template" carry those options too?
4. **Export = output only:** pick clips, size, quality, then Export. The look options become a short summary line with "Change", which opens them in place.
5. **Polish:**
   - Settings modal and projects drawer;
   - empty, loading and error states;
   - keyboard focus, contrast and 44 px touch targets;
   - a final pass at 375 / 768 / 1440 px.

After each stage:
- `tsc -b`, 46 unit tests and 31 Playwright tests;
- a browser check at three sizes;
- restart `run.bat`;
- a local commit on `ux-redesign` (no push).

## 5. Owner rules added after stage 1 (2026-11-28)

- No sparkle or magic-wand icons anywhere; icons say what the action does.
- The Get clips card asks how many clips and how long before anything runs (shared with the clip finder, remembered).
- The "Fix words the transcript gets wrong" feature is removed.
- Design skills for this work live in `.claude/skills/` (local): frontend-design, design-critique, ux-copy, accessibility-review, design-system, and openclip-ux (these rules).

## 6. Stage 2 — Edit (2026-11-28)

- Phone/tablet: preview capped (42vh / 50vh), play bar wraps, tools come right after the preview; checks and timeline follow.
- Tool tabs show full names (fit at 375 px, scroll sideways below that).
- Screen-arrangement menu renamed "View" (was a second "Layout").
- No redirects: caption style shown open in Text; "Change caption & title style" (jumped to Templates) removed; face detection downloads inside Framing and the B-roll cut-out; AI key box opens over the editor.
- Accessibility: dim text colour raised to 4.5:1 on panels; 44 px back-to-start and tool tabs; 36 px safe-area buttons.

## 7. Automatic layout (2026-11-28)

- Pick once which layouts your videos have (2/3/4 people, screen share, gameplay; one person is always on): Get clips card, Edit → Layout, Export → Framing show the same setting (`export.auto_layouts`, older `auto_split_*` keys kept in sync).
- Each clip is checked about twice a second on this computer (`services/layoutDetect.ts`, decisions in `layoutPlanner.ts`): screen share = a small corner face inside a box with straight edges (plus a second look at the same box when the face is hidden); people = the existing face split. Switches snap to the real cut frame.
- Result saved per clip as `edits.layoutSegments` (absolute source seconds) and drawn the same way by the preview (`ClipComposition` → `LayoutSegmentsLayer`) and the export (`canvasRenderer`). Runs when a clip opens in Edit, or at export for clips never opened. Picking a layout by hand sets `layoutManual` and turns Auto off for that clip.
- Edit → Layout: an Auto tile, the stretches found in the clip (change any stretch, Move boxes per stretch, Check again). Boxes moved by hand are kept on a new check.
- Fix: the frame decoder now applies the MP4 edit list (most files start 1–2 frames in), so exported frames line up with the audio and the preview.
- The old export-only auto-split pre-pass is no longer used.
