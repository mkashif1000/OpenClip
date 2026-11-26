import { useEffect, useState } from 'react';
import { FolderOpen, AlertTriangle } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useUIStore } from '@/stores/uiStore';
import { linkStatus, reconnectLinked } from '@/services/opfs';

/**
 * Big videos are read from where they are on the computer (not copied). After
 * the browser restarts it needs one click to allow that again.
 */
export function LinkedVideoBanner() {
  const path = useProjectStore((s) => s.currentProject?.video_file?.path);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const [status, setStatus] = useState<'none' | 'ready' | 'permission' | 'missing'>('none');
  useEffect(() => {
    let live = true;
    setStatus('none');
    if (path) void linkStatus(path).then((s) => { if (live) setStatus(s); });
    return () => { live = false; };
  }, [path]);
  if (!path || (status !== 'permission' && status !== 'missing')) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-accent/10 px-4 py-2.5 text-sm text-text">
      {status === 'permission' ? <FolderOpen className="h-4 w-4 shrink-0 text-accent" /> : <AlertTriangle className="h-4 w-4 shrink-0 text-error" />}
      <span className="min-w-0 flex-1">
        {status === 'permission'
          ? 'This project reads its video straight from your computer (nothing was copied). Allow access to keep working.'
          : 'The video for this project was moved, renamed or deleted on your computer. Choose it again to keep working.'}
      </span>
      {status === 'permission' ? (
        <button type="button" className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black"
          onClick={async () => { if (await reconnectLinked(path)) location.reload(); }}>Allow access</button>
      ) : (
        <button type="button" className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black" onClick={() => setActiveTab('import')}>Choose the video</button>
      )}
    </div>
  );
}
