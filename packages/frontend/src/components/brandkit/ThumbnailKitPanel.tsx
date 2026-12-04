import { useState } from 'react';
import { ImageDown, FileText, Files, PenLine } from 'lucide-react';
import type { ClipData } from '@/types';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { SwitchRow, useExport } from '@/components/brandkit/KitPanels';
import { ThumbLookTiles, ThumbnailStudio } from '@/components/thumbnails/ThumbnailStudio';
import { SAMPLE_CLIP, activeThumbStyle, removeThumbLook, saveThumbStyle, savedThumbLooks, type SavedThumbLook } from '@/services/thumbnailStyle';

/**
 * The brand kit's thumbnail: its design (a premade look, one of yours, or
 * your own made in the studio), whether every clip gets one in its download,
 * and the caption text files that go with the videos.
 */
export function ThumbnailKitPanel({ clip }: { clip: ClipData | null }) {
  const [exp, set] = useExport();
  const [studio, setStudio] = useState(false);
  const [mine, setMine] = useState<SavedThumbLook[]>(savedThumbLooks);
  const videoId = useProjectStore((s) => s.currentProject?.video_file?.path);
  const clips = useClipStore((s) => s.clips);
  const style = activeThumbStyle(exp);
  const live = !!(videoId && clip);
  const files = exp.caption_files ?? {};
  const setFiles = (p: { each?: boolean; batch?: boolean }) => {
    const n = { ...files, ...p };
    set({ caption_files: n.each || n.batch ? { each: n.each || undefined, batch: n.batch || undefined } : undefined });
  };
  return (
    <div className="max-w-[640px] space-y-8">
      <section aria-label="Thumbnail downloads">
        <SwitchRow icon={ImageDown} label="Make a thumbnail for every clip" checked={!!exp.thumbnail_auto} onChange={(v) => set({ thumbnail_auto: v || undefined })}
          desc="Each clip made with this kit gets one in this design, from its own frame and title, in its download and in the zip." />
        <SwitchRow icon={FileText} label="Caption file for each clip" checked={!!files.each} onChange={(v) => setFiles({ each: v })}
          desc="A .txt next to each video: the title, the post caption and hashtags ready to paste, and what is said with times." />
        <SwitchRow icon={Files} label="One caption file for all clips" checked={!!files.batch} onChange={(v) => setFiles({ batch: v })}
          desc="One .txt in the zip with every clip numbered, after a list of contents." />
      </section>

      <section aria-label="Thumbnail design" className="space-y-4 border-t border-white/[0.06] pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-[13px] font-semibold text-text">Design</h4>
            <p className="mt-0.5 text-xs leading-5 text-text-dim">
              Pick a look, or make your own: every setting, your words and a saved look of yours are in the editor.
              {live ? ' Shown with your first clip.' : ' Shown on a sample picture until you open a video.'}
            </p>
          </div>
          <button type="button" onClick={() => setStudio(true)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-[#1a1408] hover:bg-accent-hover">
            <PenLine className="h-4 w-4" /> Edit the design
          </button>
        </div>
        <ThumbLookTiles videoId={live ? videoId : undefined} clip={live && clip ? clip : SAMPLE_CLIP} style={style} columns={4} mine={mine}
          onPick={(s) => { saveThumbStyle(s); set({ thumbnail: s }); }} onRemove={(id) => setMine(removeThumbLook(id))} />
      </section>

      {studio && (
        <ThumbnailStudio open onClose={() => { setStudio(false); setMine(savedThumbLooks()); }} videoId={live ? videoId : undefined}
          clips={live ? clips : []} focusClipId={clip?.clip_id ?? null} />
      )}
    </div>
  );
}
