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
