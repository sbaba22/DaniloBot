/** Colore del tavolo e dorso delle carte scelti, salvati sul dispositivo. */
import { useSyncExternalStore } from 'react';
import { BACKS, FELTS } from '@danilobot/engine';

const listeners = new Set<() => void>();

const read = (key: string, items: { id: string }[]): string => {
  try {
    const v = localStorage.getItem(key);
    if (items.some((x) => x.id === v)) return v!;
  } catch {
    /* ignora */
  }
  return items[0].id;
};

function choose(key: string, id: string): void {
  localStorage.setItem(key, id);
  applyFelt();
  for (const l of listeners) l();
}

const FELT_KEY = 'danilobot.felt.v1';
const BACK_KEY = 'danilobot.back.v1';

export const getFelt = () => read(FELT_KEY, FELTS);
export const setFelt = (id: string) => choose(FELT_KEY, id);
export const getBack = () => read(BACK_KEY, BACKS);
export const setBack = (id: string) => choose(BACK_KEY, id);

/** I colori stanno in styles.css, sotto [data-felt]. */
export function applyFelt(): void {
  document.documentElement.dataset.felt = getFelt();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useFelt = () => useSyncExternalStore(subscribe, getFelt);
export const useBack = () => useSyncExternalStore(subscribe, getBack);
