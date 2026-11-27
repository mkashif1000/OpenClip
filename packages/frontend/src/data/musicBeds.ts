/** Built-in background music beds (CC0, bundled in public/music; see LICENSE.txt there). */
export interface MusicBed { id: string; name: string; mood: string; file: string }

const BASE = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/').replace(/\/?$/, '/');

export const MUSIC_BEDS: MusicBed[] = [
  { id: 'ominous', name: 'Ominous', mood: 'Dark, tense', file: 'ominous.mp3' },
  { id: 'sirens', name: 'Sirens in Darkness', mood: 'Mysterious', file: 'sirens.mp3' },
  { id: 'sector', name: 'Sector', mood: 'Cold, investigative', file: 'sector.mp3' },
  { id: 'airy', name: 'Airy', mood: 'Calm, spacious', file: 'airy.mp3' },
  { id: 'pulse', name: 'Pulse', mood: 'Driving, urgent', file: 'pulse.mp3' },
];

export function musicBedUrl(id: string | undefined | null): string | null {
  const bed = MUSIC_BEDS.find((b) => b.id === id);
  return bed ? `${BASE}music/${bed.file}` : null;
}
