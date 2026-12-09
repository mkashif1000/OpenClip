import type { DuoCaptionConfig } from '@viral-clipper/shared/rendering/duoConfig';

export interface FileUpload {
  file_id: string;
  filename: string;
  file_type: 'video' | 'srt' | 'json';
  size_bytes: number;
  path: string;
  duration?: number;
  width?: number;
  height?: number;
  fps?: number;
  /** The frame rate was read from the file (older imports assumed 30). */
  fps_probed?: boolean;
}

export interface SubtitleEntry {
  start: string;
  end: string;
  text: string;
}

/** A B-roll insert added by the user in the Edit tab. */
export interface ClipSignals {
  energy: number;
  peaks: number;
  reactions: number | null;
  faces: number | null;
  score: number;
}

export interface ClipBroll {
  /** Start this far into the B-roll video (seconds), e.g. the second half of a split piece. */
  mediaOffsetSec?: number;
  id: string;
  /** Absolute source seconds where the B-roll begins. */
  startSec: number;
  /** Absolute source seconds where the B-roll ends. */
  endSec: number;
  /** OPFS file id of the uploaded video. */
  fileId: string;
  /** Display label (filename, query, etc.). */
  label?: string;
  /** A still photo instead of a video (gets a slow zoom), or a generated scene (no file). */
  kind?: 'video' | 'image' | 'scene';
  /** Generated scene (X post, map) for kind 'scene'. */
  scene?: import('@viral-clipper/shared/rendering/scenes').Scene;
  /** Photos: a huge word set behind the person in it. */
  bigWord?: string;
  /** How it comes in and goes out (default fade). */
  transition?: import('@viral-clipper/shared/rendering/brollFx').BrollTransition;
  /** How it leaves (none set = the old behaviour: symmetric transitions leave the way they came). */
  transitionOut?: import('@viral-clipper/shared/rendering/brollFx').BrollTransition;
  /** Box on the frame (fractions, top-left origin); full screen when absent. */
  placement?: { x: number; y: number; w: number; h: number } | null;
  /** Part of the picture or video to show (fractions of its size); the whole thing when absent. */
  crop?: { x: number; y: number; w: number; h: number } | null;
  /** How `crop` was set: the slot shape an automatic crop was made for, or 'hand' once you crop it yourself. */
  cropAuto?: string;
  /** Timeline row (0 = bottom). Rows above show on top. */
  track?: number;
  /** Colour treatment (black & white, gold, night vision…). */
  grade?: import('@viral-clipper/shared/rendering/brollFx').BrollGrade;
  /** 'glow': the whole picture on a soft glow instead of cropped to fill. */
  fit?: import('@viral-clipper/shared/rendering/brollFx').BrollFit;
  /** Tracking box + arrow over it. */
  hud?: boolean;
}

/** A B-roll suggestion from the AI clip finder: what to show, and when. */
export interface BrollCue {
  /** Absolute source seconds the visual should appear at. */
  at: number;
  /** 1–4 word concrete stock-footage search query. */
  query: string;
  /** Optional suggested length in seconds. */
  duration?: number;
}

/** Per-clip user edits made in the Edit tab. Stored on the clip itself. */
export type MusicDuck = 'off' | 'light' | 'medium' | 'strong';
export interface MusicClipSettings {
  /** Absolute source seconds; unset = from the clip start / to the clip end. */
  start?: number;
  end?: number;
  /** Seconds. */
  fadeIn?: number;
  fadeOut?: number;
  /** Lower the music while someone talks. Unset = the template's setting. */
  duck?: MusicDuck;
  /** The music's volume in this clip (0–1). Unset = the brand kit's volume. */
  volume?: number;
}

export interface ClipEdits {
  /**
   * Absolute source-time ranges to cut from the final render — produced when
   * the user disables words in the transcript editor. Combined with auto
   * silence/filler removal when both are active.
   */
  cutRanges?: Array<{ start: number; end: number }>;
  /** Source-time ranges whose words are left out of the captions only (the video and audio keep them). */
  captionCuts?: Array<{ start: number; end: number }>;
  /** Optional title override (renders instead of clip.title). */
  customTitle?: string;
  /** Title font family override (e.g. "Inter", "Arial", "Impact"). */
  titleFont?: string;
  /** User-curated B-roll plan; overrides the auto-planner when present. */
  brolls?: ClipBroll[];
  /** Layout override (currently 'standard' or 'pip'; split-screen TBD). */
  layout?: 'standard' | 'pip' | 'gameplay' | 'split-2v' | 'split-2h' | 'split-3' | 'split-4' | 'boxed';
  /**
   * Per-clip PIP configuration (saved when the user edits PIP boxes inline
   * on the Edit-tab preview). Renderer reads this when layout === 'pip'.
   */
  pipConfig?: PIPConfig;
  /**
   * Source crop boxes for each region of the current layout. One entry per
   * region in the order returned by getSplitRegions(layout). Coordinates are
   * normalized to the source video [0,1] (x, y, w, h). Box aspect ratio is
   * locked at edit time to match its output region's aspect.
   * Used by split-2v / split-3 / split-4 / gameplay (and PIP if present).
   */
  regionCrops?: Array<{ x: number; y: number; w: number; h: number }>;
  /**
   * Optional time window (seconds relative to clip start) during which the
   * split/gameplay layout is shown; outside it the clip renders full-frame.
   * Null/absent = the layout covers the whole clip.
   */
  layoutRange?: { start: number; end: number } | null;
  /**
   * Automatic layout, stretch by stretch (absolute source seconds). Present =
   * this clip uses the automatic layout; an empty list = checked, one person
   * full screen throughout. Picking a layout by hand removes it.
   */
  layoutSegments?: import('@viral-clipper/shared/rendering/geometry').LayoutSegment[];
  /** A layout was picked by hand for this clip: the automatic layout leaves it alone. */
  layoutManual?: boolean;
  /** Show the title on this clip even when the template has titles off. */
  titleShow?: boolean;
  /** Which layout choices the last check used (checked again when they change). */
  layoutCheckedFor?: string;
  /**
   * Per-word color tier for the title (multi-color titles). One entry per
   * whitespace-separated word of the active title text:
   *   0 = base (title.font_color), 1 = title.highlight_color, 2 = title.accent_color.
   * Auto-generated when a template is applied; editable in the Edit tab.
   */
  titleColors?: number[];
  /** The opening hook: a styled line over the first seconds. */
  hook?: import('@viral-clipper/shared/rendering/hookStyles').ClipHook;
  /** Name tags and location cards (source seconds). */
  lowerThirds?: import('@viral-clipper/shared/rendering/lowerThirds').LowerThirdItem[];
  /** Free text on screen for a time range (source seconds). */
  /** Texts on screen (the old opening hook is one of these too, id 'hook'). */
  textOverlays?: import('@viral-clipper/shared/rendering/cards').TextOverlayItem[];
  /** Playback speed: one number, or a curve over the clip (lib/clipSpeed). */
  speed?: import('@/lib/clipSpeed').ClipSpeed;
  /** Music for this clip: a track path from the project's music, 'none', or unset for the project's pick. */
  musicTrack?: string;
  /** When the title is on screen (absolute source seconds). Unset = the template's timing. */
  titleRange?: { start: number; end: number };
  /** How the music plays in this clip: when (absolute source seconds), fades, and lowering under speech. */
  music?: MusicClipSettings;
  /** Timeline lanes switched off for this clip (kept, just not shown or exported). */
  lanesOff?: Partial<Record<'broll' | 'sfx' | 'captions' | 'title' | 'music', boolean>>;
  /** The clip's range before a different take was picked (so you can go back). */
  takeBase?: { start: number; end: number };
  /** Generated voice-overs placed at a source time (audio saved in browser storage). */
  voiceovers?: Array<{ id: string; text: string; voiceId: string; at: number; fileId: string; duration: number }>;
  /** A different template for just this clip (premade id or "saved:<id>"); unset = the project's template. */
  templateId?: string;
  /** Full-frame framing: the point of the source to keep centred (0–1). Unset = follow the speaker automatically. */
  frameFocus?: { x: number; y: number } | null;
  /** Follow something you picked (Edit → Layout → Framing): the box you drew and the tracked path. */
  follow?: { at: number; box: { x: number; y: number; w: number; h: number }; path: Array<[number, number, number]>; found: number; label?: string };
  /** Where the speaker's face was found (filled automatically; the preview's starting framing). */
  autoFocus?: { x: number; y: number } | null;
  /** Source second to take this clip's thumbnail from (set in Edit). */
  thumbAt?: number;
  /** Source second for the thumbnail's picture box (panel layout). */
  thumbInsetAt?: number;
  /** Your own picture for the thumbnail's picture box (a small JPEG data URL). */
  thumbInsetImage?: string;
  /** Your own words for this clip's thumbnail (new lines kept); unset = the title. */
  thumbText?: string;
  /** Sound effects placed on the timeline: a built-in sound id or "file:<fileId>", at absolute source seconds. */
  /** Sound effects: `at` is the hit moment (source s); fades in seconds; brollId/edge link a template sound to a B-roll piece. */
  sfx?: Array<{ id: string; sound: string; at: number; volume?: number; fadeIn?: number; fadeOut?: number; brollId?: string; edge?: 'in' | 'out'; auto?: boolean | 'word' | 'zoom' | 'emoji' | 'frame' | 'text' }>;
  /** The automatic sound effects were placed on this clip (so they are not added again at export). */
  sfxFilled?: boolean;
  /** Punch-ins edited by hand (source seconds; amount 1.05–2.4). Unset = the automatic plan. */
  zooms?: Array<{ id: string; start: number; end: number; amount: number }>;
  /** Speaker changes, by source time: from `t` on, `speaker` (0 or 1) is talking. */
  speakerTurns?: Array<{ t: number; speaker: number }>;
  /** Auto Hook: a short teaser moment from inside the clip played first as a cold open. */
  hookSegment?: { start: number; end: number; text?: string } | null;
  /** Turn off Auto Hook for this clip even when the kit/project enables it. */
  hookDisabled?: boolean;
}

/** An image intro or outro card: the picture (data URL), its centre (% of the frame) and width (% of the frame width). */
export interface CardImage {
  src: string;
  x: number;
  y: number;
  w: number;
}

export interface ClipData {
  clip_id: string;
  index: number;
  title: string;
  start_time: number;
  end_time: number;
  duration: number;
  score: number;
  scoreReasons?: string[];
  preview_text: string;
  entries: SubtitleEntry[];
  status: 'pending' | 'processing' | 'completed' | 'failed';
  output_file: string | null;
  /** Lightweight organization metadata for the clip library. */
  favorite?: boolean;
  /** Your own groups this clip is in (Export → clip list). */
  collections?: string[];
  tags?: string[];
  notes?: string;
  /** Per-clip user edits from the Edit tab (transcript cuts, title, B-roll). */
  edits?: ClipEdits;
  /** B-roll search cues suggested by the AI clip finder (used by auto B-roll). */
  brollCues?: BrollCue[];
  /** One-line reason the AI picked this clip. */
  reason?: string;
  /** Important words the AI picked; colored in the captions when enabled. */
  keywords?: string[];
  /** Emoji to pop above the captions when a word is spoken. */
  emojis?: Array<{ word: string; emoji: string }>;
  /** Viral-score breakdown from the AI (0–100 each). */
  scores?: { hook?: number; flow?: number; value?: number; trend?: number };
  /** Render-time only: real word times per entry (from the word-level transcript). */
  word_times?: Array<Array<[number, number]> | null>;
  /** Caption translations, one per language, each aligned 1:1 with `entries`. */
  translations?: Record<string, string[]>;
  /** The background track the AI picked for this clip (its name; matched to the kit's music). */
  ai_music?: string;
  /** AI-written post description and hashtags (with "#"). */
  description?: string;
  hashtags?: string[];
  /** Questions that get viewers commenting (AI-written, editable). */
  comment_questions?: string[];
  /** Scores from the video itself (Rank by the video), 0–100; null = signal not available. */
  signals?: ClipSignals;
  /** Length the AI first suggested (to learn whether you trim longer or shorter). */
  ai_duration?: number;
  /** The AI's own overall score, before OpenClip's checks (score is the final one). */
  ai_score?: number;
  /** A short on-screen text hook suggested by the AI for the first seconds. */
  hook_text?: string;
  /** Non-contiguous source spans stitched together into one narrative clip (fluff removed). */
  segments?: Array<{ start: number; end: number }>;
}

/** Caption look presets — implemented identically in the Remotion preview and the canvas export renderer. */
export type CaptionPreset = 'karaoke' | 'pop' | 'box' | 'minimal' | 'plain' | 'word' | 'look';

export interface SubtitleStyle extends DuoCaptionConfig {
  enabled?: boolean;
  italic?: boolean;
  text_case?: 'upper' | 'lower' | 'original';
  letter_spacing?: number;
  line_height?: number;
  position_x?: number;
  rotation?: number;
  text_align?: 'left' | 'center' | 'right';
  bg_color?: string;
  bg_opacity?: number;
  bg_padding?: number;
  bg_radius?: number;
  shadow_color?: string;
  shadow_blur?: number;
  shadow_x?: number;
  shadow_y?: number;
  active_text_color?: string;
  font_name: string;
  font_size: number | null;
  bold: boolean;
  primary_color: string;
  highlight_color: string;
  outline_color: string;
  outline_width: number;
  position: string;
  margin_v: number | null;
  /** Max caption width as a % of frame width (controls wrapping). */
  max_width?: number;
  preset?: CaptionPreset;
  /** Color for highlighted keywords (turned on in Export). */
  keyword_color?: string;
  /** Base caption color for the second speaker (when speakers are marked in Edit). */
  speaker2_color?: string;
  // Animated "look" captions (preset 'look'): see shared rendering/captionLook.ts.
  words_per_page?: number;
  reveal?: 'page' | 'word';
  entrance?: 'none' | 'pop' | 'bounce' | 'rise' | 'fade' | 'zoom' | 'drop' | 'blur' | 'blurpop';
  active_style?: 'none' | 'color' | 'box' | 'underline' | 'fill' | 'glow';
  active_scale?: number;
  glow_color?: string;
  glow_blur?: number;
  gradient_to?: string;
  outline2_color?: string;
  outline2_width?: number;
  upcoming_opacity?: number;
  word_bg?: boolean;
  spoken_color?: string;
  tilt?: number;
  /** Stand-out words: chosen words of each caption get a bigger look of their own, on their own row. */
  emphasis?: 'none' | 'keyword' | 'last' | 'longest';
  /** Stand-out size × the caption size (when a look has no size of its own). */
  emphasis_scale?: number;
  /** Looks for stand-out words; with several, each caption uses one of them. */
  emphasis_looks?: import('@viral-clipper/shared/rendering/subtitleConfig').EmphasisLookConfig[];
  /** Over full-screen B-roll: the same captions, or small plain subtitles. */
  broll_captions?: 'same' | 'plain';
  /** Fixed name under the captions ("JULIAN DOREY"), the whole clip. */
  tag_text?: string;
  tag_color?: string;
  tag_opacity?: number;
  /** Tag size × caption size (0.55 default). */
  tag_scale?: number;
  tag_font?: string;
  /** Library id of the look this style came from (for the picker). */
  look_id?: string;
}

export interface TitleStyle {
  enabled?: boolean;
  /** Show the title only for the first N seconds of each clip (unset or 0 = the whole clip). */
  show_seconds?: number;
  bold?: boolean;
  italic?: boolean;
  text_case?: 'upper' | 'lower' | 'original';
  letter_spacing?: number;
  line_height?: number;
  position_x?: number;
  rotation?: number;
  text_align?: 'left' | 'center' | 'right';
  outline_color?: string;
  outline_width?: number;
  shadow_color?: string;
  shadow_blur?: number;
  shadow_x?: number;
  shadow_y?: number;
  font_size: number | null;
  font_color: string;
  bg_color: string;
  bg_opacity: number;
  padding: number;
  position: string;
  position_y?: number;
  border_radius?: number;
  max_chars_per_line: number | null;
  /** Optional font family. Per-clip overrides (clip.edits.titleFont) shadow this. */
  font_name?: string;
  /** Highlight color for tier-1 title words (multi-color titles). */
  highlight_color?: string;
  /** Accent color for tier-2 title words (multi-color titles). */
  accent_color?: string;
  /** Max title width as a % of frame width (width-based wrapping). */
  max_width?: number;
  /** Second line (after a new line or " | " in the title): its colour and size × font size. */
  line2_color?: string;
  line2_scale?: number;
  /** ALL-CAPS words in the font's heaviest weight. */
  caps_bold?: boolean;
  /** How the title is laid out (see TITLE_LAYOUTS): one box, a box per line, stickers, marker… */
  layout?: import('@viral-clipper/shared/rendering/overlays').TitleLayout;
}

export interface ExportSettings {
  format: string;
  /** Also render these sizes in the same export (format preset ids). */
  extra_formats?: string[];
  width: number;
  height: number;
  codec: string;
  crf: number;
  preset: string;
  audio_bitrate: string;
  /** Normalize final program loudness for social platforms. */
  normalize_audio?: boolean;
  /** Light speech cleanup before final AAC encoding. */
  clean_audio?: boolean;
  /** Enhance speech amounts, 0–100 (default 50): background-noise removal and voice boost. */
  clean_noise?: number;
  clean_voice?: number;
  /** Preview-only social UI safe-zone overlay. */
  show_safe_zones?: boolean;
  /** Which app's interface to draw over previews (preview only). */
  safe_zone?: 'none' | 'tiktok' | 'reels' | 'shorts';
  /** Cut silences and filler words at render time. */
  remove_silences?: boolean;
  /** Pause tightening strength for the silence remover. */
  silence_level?: 'natural' | 'tight' | 'gapless';
  /** Also remove verbal tics like "you know" / "I mean". */
  remove_filler_phrases?: boolean;
  /** Add a soft whoosh at B-roll cuts. */
  broll_sfx?: boolean;
  /** Keep the speaker centered via on-device face tracking. */
  face_tracking?: boolean;
  face_tracking_mode?: 'smart' | 'rapid' | 'largest' | 'active';
  /** Split sustained, clear two-person shots after frame-by-frame verification. */
  auto_split_faces?: boolean;
  /** Most people the automatic split shows: 2 (stacked), 3 (thirds) or 4 (2×2). Default 4. */
  auto_split_people?: 2 | 3 | 4;
  /** Split verified screen shares into content above and an enlarged corner-webcam speaker below. */
  auto_split_screen_share?: boolean;
  /** Center enabled captions at the seam only while either automatic split mode is active. */
  auto_split_center_captions?: boolean;
  /**
   * Layouts your videos have (picked once): each clip is checked and switches
   * between them by itself, shot by shot. One person full screen is always on.
   */
  auto_layouts?: Array<'split-2h' | 'split-3' | 'split-4' | 'screen' | 'gameplay'>;
  /** The layout new clips start in (set before any clips exist; e.g. 'boxed' = Fit). */
  start_layout?: string;
  /** Fit layout: the shape of the video box ('original' = the video's own shape). */
  fit_crop?: 'original' | '4:3' | '1:1';
  /** Overlay relevant stock B-roll (requires a free Pexels/Pixabay key). */
  broll?: boolean;
  /** Decoration around the boxed video (post card, blurred background, color). */
  frame?: 'none' | 'post-light' | 'post-dark' | 'blur' | 'color';
  /** Post-card display name / handle (without "@") / verified badge. */
  frame_name?: string;
  frame_handle?: string;
  frame_verified?: boolean;
  /** Background color for the 'color' frame. */
  frame_bg?: string;
  /** Corner radius (output px) of the inset video in the 'boxed' layout. */
  box_radius?: number;
  /** Boxed inset geometry as % of frame (centered horizontally). */
  box_width?: number;
  box_height?: number;
  box_y?: number;
  /** Punch-in zooms on caption changes and keywords (standard layout only). */
  auto_zoom?: boolean;
  /** Color important words in the captions (AI keywords, or picked automatically). */
  keyword_highlight?: boolean;
  /** Pop an emoji above the captions when a matching word is spoken. */
  auto_emoji?: boolean;
  /** Mask swear words in captions, title and caption files. */
  censor_captions?: boolean;
  /** Also bleep swear words in the audio. */
  censor_bleep?: boolean;
  /** Hook card over the first 1.6 s (the clip title, big). */
  /**
   * Hook card: open with the video in a rounded card under the title, then
   * grow it into the full frame (see shared rendering/hook.ts).
   */
  hook_card?: boolean;
  /** Seconds before it grows; 0 = when the first sentence ends. */
  hook_seconds?: number;
  /** Card width/height/top as % of the frame, corner radius as % of its width. */
  hook_width?: number;
  hook_height?: number;
  hook_y?: number;
  hook_radius?: number;
  hook_bg?: string;
  /** Seconds the card takes to grow to full frame (default 0.6). */
  hook_grow?: number;
  /** How the opening card grows: smooth, quick or steady. */
  hook_ease?: 'smooth' | 'quick' | 'steady';
  /** What the headline does as the card grows: slide (up and fade), fade, or stay. */
  hook_title_exit?: 'slide' | 'fade' | 'stay';
  /** Captions inside the card, % of the card height from its top. */
  hook_caption_y?: number;
  /** Fit each B-roll piece to its subject (face or detail) when its shape differs from the slot. On unless false. */
  broll_autocrop?: boolean;
  /** Auto zoom style: 'subtle' alternation or 'punch' hard cuts to a close-up (with auto_zoom on). */
  camera_style?: 'subtle' | 'punch';
  /** Close-up size for 'punch' (1.3–2.2). */
  punch_amount?: number;
  /** Slow push-in inside every shot. */
  push_in?: boolean;
  /** Reaction cutaways: briefly reframe on the listener every few seconds (needs face tracking and two people in shot). */
  reaction_shots?: boolean;
  /** Export frame rate: the source's, or a fixed 24 (filmic) / 30. */
  frame_rate?: 24 | 30 | 60;
  /** Template defaults for new B-roll pieces: transition, colour, and how much AI B-roll to add. */
  broll_transition?: import('@viral-clipper/shared/rendering/brollFx').BrollTransition;
  broll_transition_out?: import('@viral-clipper/shared/rendering/brollFx').BrollTransition;
  /** Several effects: each new B-roll piece picks one of these at random. */
  broll_transition_mix?: boolean;
  broll_transitions_in?: Array<import('@viral-clipper/shared/rendering/brollFx').BrollTransition>;
  broll_transitions_out?: Array<import('@viral-clipper/shared/rendering/brollFx').BrollTransition>;
  /** Where new B-roll goes: full screen, split screen (bottom half, speaker on top), or a mix of both. */
  broll_layout?: 'full' | 'split' | 'mix';
  /** A line at the seam of a split screen (colour), e.g. '#E0201B'. */
  split_line_color?: string;
  /** Thickness of the line between split halves, in pixels on a 1920-tall frame (default 8). */
  split_line_width?: number;
  broll_grade?: import('@viral-clipper/shared/rendering/brollFx').BrollGrade;
  broll_density?: 'light' | 'normal' | 'dense';
  /** Colour of the whole video: a premade filter (shared/rendering/videoGrade), its strength 0..100, and your own adjustments. */
  video_filter?: string;
  video_filter_strength?: number;
  video_adjust?: import('@viral-clipper/shared/rendering/videoGrade').VideoAdjust;
  /** Built-in music bed under every clip (data/musicBeds.ts), when the project has no music of its own. */
  music_bed?: string;
  /** Built-in moods to shuffle between, one per clip (music_bed is the first). */
  music_beds?: string[];
  music_bed_volume?: number;
  /** No background music on any clip (a clip's own pick in the editor still plays). */
  music_off?: boolean;
  /** Where the music comes from: a playlist from your library, or a built-in mood. Unset = older kits (tracks if on, else the mood). */
  music_source?: 'playlist' | 'builtin';
  /** The playlist (services/playlists) the kit uses. */
  music_playlist?: string;
  /** Lower the music while someone speaks. */
  /** Lower the music while someone talks: true = medium. */
  music_duck?: boolean | 'light' | 'medium' | 'strong';
  /** Template sound effects: the sound on every B-roll cut (SFX library id), and pops/whooshes on emoji and zooms. */
  sfx_broll?: string;
  sfx_auto?: boolean;
  /** Sound pack: a built-in id or one of yours ("pack_…"); see lib/sfxPacks. */
  sfx_pack?: string;
  /** Per moment: another sound, or false to leave that moment silent. */
  sfx_moments?: Partial<Record<import('@/lib/sfxPacks').SfxMoment, string | false>>;
  /** How often sounds play (default: some). */
  sfx_amount?: 'light' | 'normal' | 'dense';
  /** Template pacing: 'gapless' removes every pause (forces silence removal while the template is on). */
  pacing?: 'gapless';
  /** 'shorts': compressed and loud (−14 LUFS) like social shorts; otherwise −16 LUFS when normalising. */
  loudness?: 'standard' | 'shorts';
  /** Brand: a text watermark under the captions (channel name), on every clip. Not part of templates. */
  caption_watermark?: { text: string; color?: string; opacity?: number; scale?: number; font?: string };
  /** Brand: text placed anywhere on every clip ("Episode #498", a handle), optionally for part of it. */
  text_labels?: import('@viral-clipper/shared/rendering/cards').TextLabel[];
  /** The brand kit's thumbnail design (services/thumbnailStyle); unset = your last used look. */
  thumbnail?: import('@/services/thumbnailStyle').ThumbnailStyle;
  /** Make a thumbnail for every clip and put it in the downloads. */
  thumbnail_auto?: boolean;
  /** Caption text files in the downloads: one per clip, and/or one for all clips. */
  caption_files?: { each?: boolean; batch?: boolean };
  intro_card?: boolean;
  /** End card over the last 2 s. */
  outro_card?: boolean;
  outro_text?: string;
  outro_handle?: string;
  /** Card customisation: intro text (empty = the clip's title), lengths, colours, background darkness 0–1. */
  intro_text?: string;
  intro_seconds?: number;
  outro_seconds?: number;
  card_text_color?: string;
  card_accent?: string;
  card_dim?: number;
  /** Each card is text (the default) or your own image. */
  intro_kind?: 'text' | 'image';
  outro_kind?: 'text' | 'image';
  /** The image for an image card: a small data URL (kept in the kit) and where it sits. */
  intro_image?: CardImage;
  outro_image?: CardImage;
  /** Fade in/out and a short dip to black around B-roll. */
  fade_transitions?: boolean;
  /** Synthesised pops on emoji and whooshes on zoom punches. */
  sound_effects?: boolean;
  /** Follow any main subject (people, pets, objects), not only faces. */
  subject_tracking?: boolean;
  /** Export at 4K (2160p) instead of 1080p. */
  export_4k?: boolean;
  /** Output resolution by the short side; unset = like the video (max 1080p). */
  export_res?: '720' | '1080' | '2160';
  /** Bitrate: smaller files, standard, or higher quality. */
  video_quality?: 'small' | 'standard' | 'high';
  /** The template last applied in the studio (only to mark it as selected). */
  applied_template?: string;
  /** Dub: speak the translated captions with this voice over a quiet original. */
  dub_voice?: string;
  /** Language code of a stored caption translation, or 'original'. */
  caption_language?: string;
  /** Brand kit: translate the captions of new clips into this language automatically (code from TRANSLATE_TARGETS). */
  auto_translate?: string;
  /** Brand kit: with several music tracks, let the AI pick one per clip ('ai'), or use the selected one ('one'). */
  music_pick?: 'ai' | 'one' | 'shuffle';
  /** Automatic layouts (brand kit): gameplay face cam across the top or floating over the game. */
  gameplay_cam?: 'top' | 'float';
  /** Screen share: the host underneath or floating over the screen. */
  screen_cam?: 'bottom' | 'float';
  /** The floating camera box: centre and width (% of the frame). */
  cam_box?: { x: number; y: number; w: number };
  /** Screen share, host underneath: how much of the frame the host gets (0.25–0.72). */
  screen_cam_share?: number;
  /** A line where layout panes meet (and around a floating box). */
  layout_divider?: { color: string; px: number };
  /** Auto Hook: check whether a clip opens strong; if not, copy the best hook moment to the start. */
  auto_hook?: boolean;
  /** Multi-section narrative clips: pick sentences from anywhere in the transcript and remove fluff. */
  narrative_clip?: boolean;
}

export interface StyleConfig {
  subtitle: SubtitleStyle;
  title: TitleStyle;
  export: ExportSettings;
}

export interface MusicTrack {
  path: string;
  filename: string;
  volume: number;
  selected: boolean;
}

export interface LogoConfig {
  file_id: string;
  filename: string;
  x: number;
  y: number;
  size: number;
  opacity: number;
}

export interface Project {
  project_id: string;
  name: string;
  created_at: string;
  video_file: FileUpload | null;
  /** Optional low-resolution proxy used only for thumbnails and editing previews. */
  preview_file?: FileUpload | null;
  srt_file: FileUpload | null;
  json_file: FileUpload | null;
  clips: ClipData[];
  styles: StyleConfig;
  status: string;
  music_folder?: string;
  music_tracks?: MusicTrack[];
  logo_config?: LogoConfig;
  /** OPFS id of the word-level timestamp JSON produced by Whisper (enables silence/filler removal). */
  whisper_words?: string | null;
  /** The video's own subtitles, kept from a link import (OPFS JSON of timed lines). Offered on setup as the transcript. */
  video_subs?: { file_id: string; lang: string; automatic: boolean; lines: number } | null;
  /** Only this part of the video is transcribed and clipped (seconds). Unset = the whole video. */
  clip_range?: { start: number; end: number } | null;
  /** What's on screen at sampled times (optional visual understanding). */
  /** Turn the visual notes off without deleting them (clips are found from the words only). */
  visual_notes_off?: boolean;
  visual_notes?: Array<{ t: number; text: string }>;
}

export interface PIPBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PIPConfig {
  contentBox: PIPBox;
  speakerBox: PIPBox;
  splitRatio: number;
}

export interface Template {
  template_id: string;
  name: string;
  description: string;
  styles: StyleConfig;
  layout?: 'standard' | 'pip' | 'boxed' | 'split-2h' | 'split-2v' | 'gameplay';
  region_crops?: Array<{ x: number; y: number; w: number; h: number }>;
  layout_range?: { start: number; end: number } | null;
  pip_config?: PIPConfig;
  /**
   * A brand kit: the template also carries every setting (not only the look),
   * plus its own logo and music. Files are the kit's own copies in browser
   * storage, so deleting a project never breaks the kit.
   */
  kit?: { logo?: LogoConfig | null; music?: MusicTrack[] };
}

export interface ClipProgress {
  type: 'clip_progress';
  project_id: string;
  clip_id: string;
  clip_index: number;
  total_clips: number;
  percent: number;
  eta_seconds: number;
  status: string;
}

export interface ClipComplete {
  type: 'clip_complete';
  project_id: string;
  clip_id: string;
  clip_index: number;
  total_clips: number;
  output_file: string;
  size_bytes: number;
}

export interface ClipError {
  type: 'clip_error';
  project_id: string;
  clip_id: string;
  error: string;
}

export interface JobComplete {
  type: 'job_complete';
  project_id: string;
  total_created: number;
  total_failed: number;
}

export type WSMessage = ClipProgress | ClipComplete | ClipError | JobComplete;

/** Pages in the sidebar (home, projects, library, brand kit = 'style', models, keys)
 *  and the steps inside one project (import = setup, edit, process = export). */
export type TabId = 'home' | 'projects' | 'library' | 'models' | 'keys' | 'import' | 'edit' | 'style' | 'process';

export const FORMAT_PRESETS: Record<string, { label: string; width: number; height: number; vertical: boolean }> = {
  // width/height are preview placeholders — the render derives real dimensions
  // from the source video (no quality loss), capped at 1080p-class.
  match_source: { label: 'Match Source (Best)', width: 720, height: 1280, vertical: true },
  vertical_9_16: { label: 'YouTube Shorts', width: 720, height: 1280, vertical: true },
  tiktok: { label: 'TikTok', width: 720, height: 1280, vertical: true },
  instagram_reels: { label: 'Instagram Reels', width: 1080, height: 1920, vertical: true },
  portrait_4_5: { label: 'Feed post 4:5', width: 1080, height: 1350, vertical: true },
  square: { label: 'Square 1:1', width: 1080, height: 1080, vertical: false },
  horizontal: { label: 'Horizontal', width: 1280, height: 720, vertical: false },
};

/** Output width ÷ height for an export format (9:16 unless the preset says otherwise). */
export function formatAspect(format: string | undefined | null): number {
  const p = FORMAT_PRESETS[format || 'match_source'];
  if (!p || format === 'match_source' || !format) return 9 / 16;
  return p.width / p.height;
}

/** True for 9:16-style tall outputs (taller than 4:5 counts too). */
export function isPortraitFormat(format: string | undefined | null): boolean {
  return formatAspect(format) < 1;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  font_name: 'Arial',
  font_size: null,
  bold: true,
  primary_color: '#FFFFFF',
  highlight_color: '#FFFF00',
  outline_color: '#000000',
  outline_width: 4,
  position: 'bottom',
  margin_v: null,
  preset: 'karaoke',
};

export const CAPTION_PRESETS: Record<CaptionPreset, { label: string; description: string }> = {
  plain: { label: 'No highlight', description: 'A consistent color for every word' },
  word: { label: 'One word', description: 'Show one spoken word at a time' },
  karaoke: { label: 'Karaoke', description: 'Active word changes color' },
  pop: { label: 'Word Pop', description: 'Active word pops bigger' },
  box: { label: 'Highlight Box', description: 'Active word on a color pill' },
  minimal: { label: 'Minimal Bar', description: 'Clean text on a dark bar' },
  look: { label: 'Animated look', description: 'A style from the caption library' },
};

export const DEFAULT_TITLE_STYLE: TitleStyle = {
  font_size: null,
  font_color: '#FFFFFF',
  bg_color: '#000000',
  bg_opacity: 0.75,
  padding: 20,
  position: 'top',
  position_y: 20,
  border_radius: 6,
  max_chars_per_line: null,
  font_name: 'Inter',
  highlight_color: '#FFD23F',
  accent_color: '#FF4D4D',
};

export const DEFAULT_EXPORT: ExportSettings = {
  format: 'match_source',
  width: 720,
  height: 1280,
  codec: 'libx264',
  crf: 23,
  preset: 'fast',
  audio_bitrate: '128k',
  normalize_audio: false,
  clean_audio: false,
  show_safe_zones: false,
  remove_silences: false,
  face_tracking: true,
  face_tracking_mode: 'smart',
  auto_split_faces: false,
  auto_split_screen_share: false,
  auto_split_center_captions: false,
  broll: false,
  box_radius: 40,
  box_width: 84,
  box_height: 52,
  box_y: 20,
};

/** Everything a brand kit sets: the look, plus brand pieces, automatic edits,
 *  sizes and sound. (Not per-project things like the translation on screen.) */
export const KIT_EXPORT_KEYS = [
  'start_layout', 'fit_crop',
  'format', 'width', 'height', 'export_res', 'video_quality',
  'clean_audio', 'clean_noise', 'clean_voice', 'normalize_audio',
  'remove_silences', 'silence_level', 'remove_filler_phrases',
  'broll', 'broll_autocrop', 'broll_sfx', 'face_tracking', 'face_tracking_mode', 'subject_tracking',
  'auto_layouts', 'auto_split_faces', 'auto_split_people', 'auto_split_screen_share', 'auto_split_center_captions',
  'auto_zoom', 'keyword_highlight', 'auto_emoji', 'censor_captions', 'censor_bleep', 'sound_effects',
  'text_labels', 'caption_watermark',
  'intro_card', 'intro_text', 'intro_seconds', 'outro_card', 'outro_text', 'outro_handle', 'outro_seconds', 'card_text_color', 'card_accent', 'card_dim',
  'intro_kind', 'outro_kind', 'intro_image', 'outro_image',
  'auto_translate', 'music_pick',
  'gameplay_cam', 'screen_cam', 'cam_box', 'screen_cam_share', 'layout_divider',
  'auto_hook', 'narrative_clip',
  'thumbnail', 'thumbnail_auto', 'caption_files',
] as const;

/** Export fields that belong to a template's LOOK (geometry + frame), as
 *  opposed to the user's encode/quality choices. Templates carry only these. */
export const LOOK_EXPORT_KEYS = [
  'box_width', 'box_height', 'box_y', 'box_radius',
  'reaction_shots', 'frame_rate', 'broll_transition', 'broll_transition_out', 'fade_transitions', 'broll_layout', 'split_line_color', 'split_line_width', 'broll_transition_mix', 'broll_transitions_in', 'broll_transitions_out', 'broll_grade', 'broll_density', 'video_filter', 'video_filter_strength', 'video_adjust', 'music_bed', 'music_beds', 'music_bed_volume', 'music_off', 'music_source', 'music_playlist', 'music_duck', 'loudness', 'pacing', 'sfx_broll', 'sfx_auto', 'sfx_pack', 'sfx_moments', 'sfx_amount', 'camera_style', 'punch_amount', 'push_in',
  'hook_card', 'hook_seconds', 'hook_width', 'hook_height', 'hook_y', 'hook_radius', 'hook_bg', 'hook_grow', 'hook_ease', 'hook_title_exit', 'hook_caption_y',
  'frame', 'frame_name', 'frame_handle', 'frame_verified', 'frame_bg',
] as const;

export function pickLookExport(exp: Partial<ExportSettings> | null | undefined): Partial<ExportSettings> {
  const out: Record<string, unknown> = {};
  if (!exp) return out;
  for (const key of LOOK_EXPORT_KEYS) out[key] = (exp as Record<string, unknown>)[key];
  // A template without a frame resets any previous template's frame.
  if (out.frame === undefined) out.frame = 'none';
  return out as Partial<ExportSettings>;
}
