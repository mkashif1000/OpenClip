import { useEffect, useState } from 'react';
import { listCustomFonts, type CustomFont } from '@/services/customFonts';

/** The user's uploaded fonts, kept in sync across pickers. */
export function useCustomFonts(): CustomFont[] {
  const [fonts, setFonts] = useState<CustomFont[]>(() => listCustomFonts());
  useEffect(() => {
    const update = () => setFonts(listCustomFonts());
    window.addEventListener('openclip:fonts-changed', update);
    return () => window.removeEventListener('openclip:fonts-changed', update);
  }, []);
  return fonts;
}
