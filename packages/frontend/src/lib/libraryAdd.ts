import type { LibraryItem } from '@/services/brollLibrary';

/**
 * "Add to timeline" from the library: the Edit tab registers how to drop an
 * item at its playhead while it's open. Pictures become B-roll, short sounds
 * a sound effect. Null when no clip is being edited.
 */
type Adder = (item: LibraryItem, at?: number) => Promise<string>;
/** Drag-and-drop type for library items (the payload is the item id). */
export const LIB_DRAG = 'application/x-openclip-library';
let adder: Adder | null = null;
const listeners = new Set<() => void>();
export function setLibraryAdder(fn: Adder | null): void { adder = fn; listeners.forEach((l) => l()); }
export function getLibraryAdder(): Adder | null { return adder; }
export function onLibraryAdderChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
