import { useEffect, useState } from 'react';

/** Height ÷ width of an image at this URL (1 until it loads). */
export function useImageRatio(url: string | null | undefined): number {
  const [ratio, setRatio] = useState(1);
  useEffect(() => {
    if (!url) return;
    let live = true;
    const img = new Image();
    img.onload = () => { if (live && img.naturalWidth) setRatio(img.naturalHeight / img.naturalWidth); };
    img.src = url;
    return () => { live = false; };
  }, [url]);
  return ratio;
}
