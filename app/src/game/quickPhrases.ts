/** Frasi rapide della chat: si mandano con un tocco. Ognuno sceglie le sue, sul proprio dispositivo. */
export const QUICK_PHRASES = ['Bella!', 'Muoviti 😴', 'Ahia', 'Che fortuna!', 'Lo sapevo', '😂', '😭', '🔥', '👏'];

export const PHRASES_MAX = 12;
export const PHRASE_LENGTH = 40;

const KEY = 'danilobot.phrases.v1';

export function loadPhrases(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.slice(0, PHRASES_MAX);
  } catch {
    /* ignora */
  }
  return QUICK_PHRASES;
}

/** null = torna alle frasi di partenza. Le righe vuote e i doppioni non si salvano. */
export function savePhrases(phrases: string[] | null): void {
  if (!phrases) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, JSON.stringify([...new Set(phrases.map((p) => p.trim()).filter(Boolean))]));
}
