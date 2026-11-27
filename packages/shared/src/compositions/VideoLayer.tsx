import React from 'react';
import { OffthreadVideo, Video, useVideoConfig, getRemotionEnvironment } from 'remotion';
import { gradeStyle, useVideoGrade, useVideoOffset } from './gradeContext';

interface VideoLayerProps {
  videoSrc: string;
  /** Seconds into the source video where this clip begins. The video is
   *  trimmed so composition frame 0 maps to this point — letting previews
   *  play the full source file directly (no server-side segment extraction). */
  clipStartSec?: number;
  /** Mute (e.g. a decorative blurred copy). */
  muted?: boolean;
  /** Which part of the source stays in frame (CSS object-position, 0–1). */
  position?: { x: number; y: number } | null;
}

export const VideoLayer: React.FC<VideoLayerProps> = ({ videoSrc, clipStartSec = 0, muted, position }) => {
  const { fps } = useVideoConfig();
  const grade = useVideoGrade();
  const offset = useVideoOffset();
  // Video in Player (browser preview), OffthreadVideo in renderer (frame-accurate)
  const VideoComponent = getRemotionEnvironment().isRendering ? OffthreadVideo : Video;
  return (
    <VideoComponent
      src={videoSrc}
      trimBefore={Math.max(0, Math.round((clipStartSec - offset) * fps))}
      muted={muted}
      // Preview only: let the picture drift a little instead of pausing to
      // re-seek on busy frames (the "gets stuck, then continues" stutter).
      {...(getRemotionEnvironment().isRendering ? {} : { acceptableTimeShiftInSeconds: 0.9, pauseWhenBuffering: false })}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        ...gradeStyle(grade),
        ...(position ? { objectPosition: `${(position.x * 100).toFixed(2)}% ${(position.y * 100).toFixed(2)}%` } : {}),
      }}
    />
  );
};
