/** Sblocchi già ottenuti, per account: restano visibili anche offline o senza storico. */
import { BACKS, type Cosmetic, FELTS, type SkillStats, isUnlocked } from '@danilobot/engine';
import { loadAccount } from './account';

const key = () => `danilobot.unlocks.v1:${loadAccount()?.username ?? ''}`;

export type CosmeticKind = 'felt' | 'back';
export interface Unlock {
  /** Tipo e id, perché tavoli e dorsi possono avere lo stesso id. */
  key: string;
  kind: CosmeticKind;
  item: Cosmetic;
}

const ALL: Unlock[] = [
  ...FELTS.map((item) => ({ key: `felt:${item.id}`, kind: 'felt' as const, item })),
  ...BACKS.map((item) => ({ key: `back:${item.id}`, kind: 'back' as const, item })),
];

function saved(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key()) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

export function unlockedKeys(stats: SkillStats): Set<string> {
  const keys = saved();
  for (const u of ALL) if (isUnlocked(u.item, stats)) keys.add(u.key);
  return keys;
}

/** Sblocchi appena raggiunti e non ancora annunciati. */
export function newUnlocks(stats: SkillStats): Unlock[] {
  const old = saved();
  return ALL.filter((u) => u.item.goal && !old.has(u.key) && isUnlocked(u.item, stats));
}

export function saveUnlocks(keys: Iterable<string>): void {
  localStorage.setItem(key(), JSON.stringify([...new Set([...saved(), ...keys])]));
}
