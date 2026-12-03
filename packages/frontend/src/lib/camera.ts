import type { ExportSettings } from '@/types';
import type { CameraStyle } from '@viral-clipper/shared/rendering/captionExtras';

/** Whether the speaker footage zooms at all (auto zoom on, or a punch-in camera from the template). */
export function zoomOn(exp: Partial<ExportSettings> | null | undefined): boolean {
  return !!exp?.auto_zoom || exp?.camera_style === 'punch';
}

/** The template's camera style for autoZoomAt. */
export function cameraFrom(exp: Partial<ExportSettings> | null | undefined, faceKnown = true): CameraStyle | undefined {
  if (!exp) return undefined;
  // A hard close-up only makes sense when we know where the face is; without
  // that it would zoom into the middle of the frame (often between people).
  const mode = exp.camera_style === 'punch' && !faceKnown ? 'subtle' : exp.camera_style ?? 'subtle';
  return { mode, amount: exp.punch_amount ?? 1.7, pushIn: !!exp.push_in };
}

/**
 * The one way to read and set the camera, used by every screen (brand kit,
 * setup, editor, export), so a template's punch-ins never read as "off".
 */
export type CameraMode = 'off' | 'subtle' | 'punch';
export function cameraMode(exp: Partial<ExportSettings> | null | undefined): CameraMode {
  return exp?.camera_style === 'punch' ? 'punch' : exp?.auto_zoom ? 'subtle' : 'off';
}
export function cameraPatch(mode: CameraMode, exp?: Partial<ExportSettings> | null): Partial<ExportSettings> {
  if (mode === 'off') return { auto_zoom: undefined, camera_style: undefined };
  if (mode === 'subtle') return { auto_zoom: true, camera_style: undefined };
  // Punch-ins zoom on their own (zoomOn); auto_zoom stays unset so a kit's punch-ins read as unchanged.
  return { auto_zoom: undefined, camera_style: 'punch', punch_amount: exp?.punch_amount ?? 1.7 };
}

/** Zoom sizes, the same words everywhere (the kit's default and each punch-in in the editor). */
export const ZOOM_SIZES = [
  { value: '1.08', label: 'Slight' },
  { value: '1.16', label: 'Medium' },
  { value: '1.35', label: 'Close' },
  { value: '1.7', label: 'Very close' },
] as const;
export const nearestZoomSize = (amount: number) =>
  ZOOM_SIZES.reduce((best, s) => (Math.abs(+s.value - amount) < Math.abs(+best.value - amount) ? s : best), ZOOM_SIZES[0]).value;
