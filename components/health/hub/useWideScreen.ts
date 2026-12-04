// True when there is room for the side rail. Used to mount the workout panel once, in the rail or in the sheet.
import { useEffect, useState } from 'react';

const QUERY = '(min-width: 1280px)';

export function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const update = () => setWide(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}
