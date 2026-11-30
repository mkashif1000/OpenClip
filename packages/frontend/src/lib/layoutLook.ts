import type { ExportSettings } from '@/types';
import type { LayoutLook } from '@viral-clipper/shared/rendering/geometry';

/** The brand kit's layout look (floating boxes, host share, divider lines), for both renderers. */
export function layoutLookFrom(exp: Partial<ExportSettings> | null | undefined): LayoutLook {
  if (!exp) return {};
  return {
    gameplayCam: exp.gameplay_cam,
    screenCam: exp.screen_cam,
    camBox: exp.cam_box,
    screenCamShare: exp.screen_cam_share,
    divider: exp.layout_divider && exp.layout_divider.px > 0 ? exp.layout_divider : null,
  };
}
