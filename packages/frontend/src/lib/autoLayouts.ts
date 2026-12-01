import type { ClipData, ExportSettings } from '@/types';
import type { AutoLayoutChoice } from '@/services/layoutPlanner';

/** The layouts you can pick, in the order shown. One person full screen is always on. */
export const AUTO_LAYOUT_OPTIONS: Array<{ id: AutoLayoutChoice; label: string; hint: string }> = [
  { id: 'split-2h', label: '2 people', hint: 'Stacked top and bottom' },
  { id: 'split-3', label: '3 people', hint: 'Speaker on top, two below' },
  { id: 'split-4', label: '4 people', hint: 'A 2×2 grid' },
  { id: 'screen', label: 'Screen share', hint: 'Screen on top, the host’s camera below' },
  { id: 'gameplay', label: 'Gameplay', hint: 'Facecam on top, the game below' },
];

export const AUTO_LAYOUT_NAMES: Record<string, string> = {
  fill: 'One person', 'split-2h': '2 people', 'split-3': '3 people', 'split-4': '4 people', screen: 'Screen share', gameplay: 'Gameplay',
};

/** The layouts picked for this project (older projects: from the previous auto-split switches). */
export function autoLayoutChoices(exp: Partial<ExportSettings> | undefined): AutoLayoutChoice[] {
  if (!exp) return [];
  if (exp.auto_layouts) return [...exp.auto_layouts];
  const out: AutoLayoutChoice[] = [];
  if (exp.auto_split_faces) {
    const max = exp.auto_split_people ?? 4;
    out.push('split-2h');
    if (max >= 3) out.push('split-3');
    if (max >= 4) out.push('split-4');
  }
  if (exp.auto_split_screen_share) out.push('screen');
  return out;
}

/** Saving the choice; the old switches follow it so summaries elsewhere stay right. */
export function autoLayoutPatch(list: AutoLayoutChoice[]): Partial<ExportSettings> {
  const people = list.filter((l) => l.startsWith('split-'));
  return {
    auto_layouts: AUTO_LAYOUT_OPTIONS.map((o) => o.id).filter((id) => list.includes(id)),
    auto_split_faces: people.length > 0,
    auto_split_people: (people.includes('split-4') ? 4 : people.includes('split-3') ? 3 : 2) as 2 | 3 | 4,
    auto_split_screen_share: list.includes('screen'),
  };
}

/** Should this clip be checked for layouts now? (Not yet checked, no layout picked by hand.) */
export function needsLayoutCheck(clip: ClipData | null | undefined, exp: Partial<ExportSettings> | undefined): boolean {
  const choices = autoLayoutChoices(exp);
  if (!clip || !choices.length) return false;
  const e = clip.edits;
  if (e?.layoutManual || (e?.layout ?? 'standard') !== 'standard') return false;
  // Not checked yet, or checked for a different set of layouts / tracking speed.
  return e?.layoutSegments === undefined || (e.layoutCheckedFor ?? '') !== choicesKey(choices, exp?.face_tracking_mode === 'rapid');
}

/** Bump the version when detection improves: clips checked before are checked again (hand edits kept). */
const DETECT_VERSION = 'v5'; // v5: 3-person active speaker on top + rapid face-lock tracking
export function choicesKey(choices: readonly string[], rapid = false): string {
  return `${DETECT_VERSION}${rapid ? ':rapid' : ''}:${[...choices].sort().join(',')}`;
}
