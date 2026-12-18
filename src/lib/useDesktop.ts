'use client';
import { useEffect, useState } from 'react';

/** True when the in-game desktop shell applies (SPEC X-031 A: viewport >= 821px wide and > 500px tall, i.e. not a phone in landscape). */
export const DESKTOP_MQ = '(min-width: 821px) and (min-height: 501px)';

export function useIsDesktop(): boolean {
  const [d, setD] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_MQ);
    const on = () => setD(mq.matches);
    on(); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return d;
}
