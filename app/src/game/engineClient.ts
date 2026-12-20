import {
  IsmctsOptions,
  Move,
  MoveStats,
  Observation,
  legalMovesObs,
  mulberry32,
  policyMove,
  sampleState,
} from '@danilobot/engine';
import type { SearchRequest, SearchResponse } from './engine.worker';

/** Livelli dei bot mostrati nell'app. */
export type BotLevel = 'facile' | 'medio' | 'difficile';

export const BOT_LEVELS: { id: BotLevel; label: string; description: string }[] = [
  { id: 'facile', label: 'Facile', description: 'Gioca d\'istinto' },
  { id: 'medio', label: 'Medio', description: 'Ragiona un po\'' },
  { id: 'difficile', label: 'Difficile', description: 'Il motore al completo' },
];

const LEVEL_ITERATIONS: Record<BotLevel, number> = { facile: 0, medio: 300, difficile: 2000 };
export const HINT_ITERATIONS = 3000;

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (r: SearchResponse) => void>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<SearchResponse>) => {
      const resolve = pending.get(e.data.id);
      pending.delete(e.data.id);
      resolve?.(e.data);
    };
  }
  return worker;
}

/** Analisi completa di una posizione (nel worker, senza bloccare l'interfaccia). */
export function analyze(obs: Observation, options: Partial<IsmctsOptions>): Promise<MoveStats[]> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, (r) => (r.stats ? resolve(r.stats) : reject(new Error(r.error))));
    getWorker().postMessage({ id, obs, options } satisfies SearchRequest);
  });
}

const rng = mulberry32((Math.random() * 2 ** 32) >>> 0);

export async function botMove(obs: Observation, level: BotLevel): Promise<Move> {
  const legal = legalMovesObs(obs);
  if (legal.length === 1) return legal[0];
  if (level === 'facile') return policyMove(sampleState(obs, rng), obs.me, 2);
  const stats = await analyze(obs, { iterations: LEVEL_ITERATIONS[level] });
  return stats[0].move;
}
