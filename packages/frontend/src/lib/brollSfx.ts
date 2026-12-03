import type { ClipEdits } from '@/types';
import { SPLIT_BOTTOM, type BrollTransition } from '@viral-clipper/shared/rendering/brollFx';

type Sfx = NonNullable<ClipEdits['sfx']>[number];
type Look = { sfx_broll?: string; broll_transition_out?: BrollTransition; broll_layout?: 'full' | 'split' | 'mix';
  broll_transition_mix?: boolean; broll_transitions_in?: BrollTransition[]; broll_transitions_out?: BrollTransition[] };

const pick = <T,>(list: T[] | undefined): T | undefined => (list?.length ? list[Math.floor(Math.random() * list.length)] : undefined);

/**
 * Keeps B-roll and its template sounds together:
 *  - a new piece gets the template's out animation (when it has none) and the
 *    template's cut sound on the way in, and on the way out when it animates out;
 *  - linked sounds follow their piece when it moves or changes length;
 *  - a piece's sounds go when the piece is deleted.
 * Sounds you delete stay deleted (only NEW pieces get them).
 */
export function withLinkedSfx(before: ClipEdits | undefined, after: ClipEdits, look: Look): ClipEdits {
  const old = new Set((before?.brolls ?? []).map((b) => b.id));
  // New pieces also follow the template's layout: split screen (B-roll in the bottom half,
  // the speaker re-framed on top) or, for "mix", every other piece split.
  let k = 0;
  const brolls = (after.brolls ?? []).map((b) => {
    if (old.has(b.id)) return b;
    let n = b;
    if (look.broll_transition_mix && !(n.kind === 'scene' && !n.scene)) {
      // Several effects: each new piece gets one at random.
      const tin = pick(look.broll_transitions_in), tout = pick(look.broll_transitions_out);
      if (tin) n = { ...n, transition: tin };
      if (tout) n = { ...n, transitionOut: tout };
    }
    if (!n.transitionOut && look.broll_transition_out) n = { ...n, transitionOut: look.broll_transition_out };
    const splitIt = look.broll_layout === 'split' || (look.broll_layout === 'mix' && k++ % 2 === 1);
    if (splitIt && !n.placement && n.kind !== 'scene') n = { ...n, placement: { ...SPLIT_BOTTOM } };
    return n;
  });
  const byId = new Map(brolls.map((b) => [b.id, b]));
  let sfx: Sfx[] = (after.sfx ?? []).filter((s) => !s.brollId || byId.has(s.brollId)).map((s) => {
    if (!s.brollId) return s;
    const b = byId.get(s.brollId)!;
    const at = s.edge === 'out' ? b.endSec : b.startSec;
    return Math.abs(at - s.at) > 1e-3 ? { ...s, at } : s;
  });
  const sound = look.sfx_broll && look.sfx_broll !== 'none' ? look.sfx_broll : null;
  if (sound) {
    for (const b of brolls) {
      // A piece split off another (it continues on a cut) gets no new sound.
      if (old.has(b.id) || (b.kind === 'scene' && !b.scene) || b.transition === 'cut') continue;
      const stamp = Date.now().toString(36);
      sfx = [...sfx, { id: `sfx_${stamp}_${b.id.slice(-4)}_in`, sound, at: b.startSec, volume: 0.8, brollId: b.id, edge: 'in' }];
      const out = b.transitionOut ?? null;
      if (out && out !== 'cut') sfx.push({ id: `sfx_${stamp}_${b.id.slice(-4)}_out`, sound, at: b.endSec, volume: 0.6, brollId: b.id, edge: 'out' });
    }
  }
  const out: ClipEdits = { ...after, brolls };
  if (sfx.length) out.sfx = sfx; else delete out.sfx;
  return out;
}
