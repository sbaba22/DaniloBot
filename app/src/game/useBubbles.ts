import { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '@danilobot/engine';

export const BUBBLE_MS = 5000;

/** Fumetti da mostrare al tavolo: per ogni posto, l'ultimo messaggio appena arrivato. */
export function useBubbles(messages: ChatMessage[] | null): Record<number, string> {
  const [bubbles, setBubbles] = useState<Record<number, { id: number; text: string }>>({});
  // I messaggi già presenti all'ingresso non compaiono; null = chat non ancora arrivata.
  const seen = useRef<number | null>(messages ? (messages.at(-1)?.id ?? 0) : null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    if (!messages) return;
    const from = seen.current;
    seen.current = messages.at(-1)?.id ?? 0;
    if (from === null) return;
    for (const { id, seat, text } of messages) {
      if (id <= from || seat === undefined) continue;
      setBubbles((b) => ({ ...b, [seat]: { id, text } }));
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        setBubbles((b) => {
          if (b[seat]?.id !== id) return b;
          const { [seat]: _, ...rest } = b;
          return rest;
        });
      }, BUBBLE_MS);
      timers.current.add(timer);
    }
  }, [messages]);

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  return Object.fromEntries(Object.entries(bubbles).map(([seat, b]) => [seat, b.text]));
}
