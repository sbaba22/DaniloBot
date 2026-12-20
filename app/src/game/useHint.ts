import { useEffect, useRef, useState } from 'react';
import type { MoveStats, Observation } from '@danilobot/engine';
import { HINT_ITERATIONS, analyze } from './engineClient';

/** Suggerimento della mossa: si azzera a ogni cambio di posizione (`version`). */
export function useHint(obs: Observation, version: unknown) {
  const [hint, setHint] = useState<{ loading: boolean; stats: MoveStats[] | null }>({ loading: false, stats: null });
  const versionRef = useRef(version);
  versionRef.current = version;

  useEffect(() => setHint({ loading: false, stats: null }), [version]);

  const request = async () => {
    const v = version;
    setHint({ loading: true, stats: null });
    try {
      const stats = await analyze(obs, { iterations: HINT_ITERATIONS });
      if (versionRef.current === v) setHint({ loading: false, stats });
    } catch {
      if (versionRef.current === v) setHint({ loading: false, stats: null });
    }
  };

  return { hint, request };
}
