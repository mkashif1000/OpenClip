/**
 * Where the title and the captions were last drawn on a canvas, as fractions
 * of the frame. The preview's on-screen handles use it so their boxes sit
 * exactly on the text, whatever the style, layout or opening card.
 */
export interface DrawnBox { x: number; y: number; w: number; h: number }
type Kind = 'title' | 'captions';
const boxes = new WeakMap<object, Partial<Record<Kind, DrawnBox | null>>>();

export function recordDrawn(canvas: unknown, kind: Kind, box: DrawnBox | null): void {
  if (!canvas || typeof canvas !== 'object') return;
  const cur = boxes.get(canvas) ?? {};
  cur[kind] = box;
  boxes.set(canvas, cur);
}
export function drawnBox(canvas: unknown, kind: Kind): DrawnBox | null {
  if (!canvas || typeof canvas !== 'object') return null;
  return boxes.get(canvas)?.[kind] ?? null;
}
