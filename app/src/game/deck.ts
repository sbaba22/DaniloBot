/** Mazzo di carte scelto (aspetto delle carte), salvato sul dispositivo. */
import { useSyncExternalStore } from 'react';

export type DeckId = 'minimal' | 'napoletane' | 'piacentine';

export const DECKS: { id: DeckId; label: string; description: string }[] = [
  { id: 'minimal', label: 'Minimal', description: 'Valore e seme, leggibili anche in piccolo' },
  { id: 'napoletane', label: 'Napoletane', description: 'Le carte tradizionali napoletane' },
  { id: 'piacentine', label: 'Piacentine', description: 'Le carte tradizionali piacentine' },
];

const KEY = 'danilobot.deck.v1';
const listeners = new Set<() => void>();

export function getDeck(): DeckId {
  try {
    const v = localStorage.getItem(KEY);
    if (DECKS.some((d) => d.id === v)) return v as DeckId;
  } catch {
    /* ignora */
  }
  return 'minimal';
}

export function setDeck(deck: DeckId): void {
  localStorage.setItem(KEY, deck);
  preloadDeck(deck);
  for (const l of listeners) l();
}

export function useDeck(): DeckId {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getDeck,
  );
}

export function deckImage(deck: Exclude<DeckId, 'minimal'>, card: number): string {
  return `/decks/${deck}/${card}.webp`;
}

/** Scarica subito tutte le carte del mazzo: così restano in cache anche offline. */
export function preloadDeck(deck: DeckId): void {
  if (deck === 'minimal' || typeof Image === 'undefined') return;
  for (let c = 0; c < 40; c++) new Image().src = deckImage(deck, c);
}
