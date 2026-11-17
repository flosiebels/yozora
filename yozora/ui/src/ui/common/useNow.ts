import { useEffect, useState } from 'react';

const HOUR_MS = 3_600_000;

/**
 * The time, for what is drawn from it and would otherwise stay as it was
 * when it was first drawn: how old the build is, in a browser that is left
 * running for weeks. Looked at again every hour, and when the window is
 * come back to.
 */
export function useNow(everyMs = HOUR_MS): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const look = () => setNow(Date.now());
    const timer = setInterval(look, everyMs);
    globalThis.addEventListener('focus', look);
    return () => {
      clearInterval(timer);
      globalThis.removeEventListener('focus', look);
    };
  }, [everyMs]);
  return now;
}
