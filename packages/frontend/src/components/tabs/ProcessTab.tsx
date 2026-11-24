import { ProcessingPanel } from '@/components/processing/ProcessingPanel';
import { OutputGallery } from '@/components/processing/OutputGallery';

export function ProcessTab() {
  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-7">
      <div className="animate-rise">
        <h2 className="font-display text-3xl text-text mb-1.5">Export</h2>
        <p className="text-sm text-text-muted max-w-2xl">
          Choose a template, pick the clips, and render. Finished clips are saved here to download.
        </p>
      </div>

      <ProcessingPanel />

      <OutputGallery />
    </div>
  );
}
