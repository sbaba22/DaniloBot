/**
 * ISMCTS (Information Set Monte Carlo Tree Search), variante "single observer".
 *
 * Differenze chiave rispetto al vecchio motore C++:
 * - un solo albero costruito su ciò che il giocatore sa davvero, invece di un
 *   albero per ogni determinizzazione: si riduce la "fusione delle strategie";
 * - a ogni iterazione si campiona una nuova distribuzione delle carte nascoste
 *   e si percorrono solo i rami legali in quella distribuzione (conteggi di
 *   "disponibilità" nella formula UCB);
 * - ogni nodo memorizza il premio del giocatore che ha fatto la mossa: gli
 *   avversari giocano per sé, non per noi;
 * - l'orizzonte è la fine del round corrente (niente round inventati).
 */

import { Observation, legalMovesObs, sampleState } from './observation';
import { InferenceOptions, makeSampler } from './inference';
import { PolicyVersion, policyMove } from './heuristic';
import { cardsInHands, solveExact } from './exact';
import { GameState, Move, applyMove, moveKey, pruneLastAce, searchMoves } from './rules';
import { Rng, pick } from './rng';

export interface IsmctsOptions {
  iterations: number;
  /** Costante di esplorazione UCB. */
  exploration: number;
  /** Probabilità di una mossa casuale nelle simulazioni (al posto dell'euristica). */
  rolloutEpsilon: number;
  /** Deduzione delle carte avversarie (false = distribuzioni uniformi). */
  inference: Partial<InferenceOptions> | false;
  /** Versione della politica euristica usata nelle simulazioni. */
  policy: PolicyVersion;
  /** Se le carte rimaste in tutte le mani sono al massimo queste, risolvi esattamente (0 = mai). */
  exactBelow: number;
  /**
   * Come scelgono gli avversari dentro l'albero:
   * - 'tree': con UCB come me (statistiche mescolate su tutte le loro mani possibili);
   * - 'policy': con il modello euristico, che conosce la loro mano.
   */
  opponentModel: 'tree' | 'policy';
}

export const DEFAULT_ISMCTS: IsmctsOptions = {
  iterations: 5000,
  exploration: 0.7,
  rolloutEpsilon: 0.1,
  inference: {},
  policy: 2,
  exactBelow: 0, // spento: nelle prove non migliorava il gioco
  opponentModel: 'tree',
};

export interface MoveStats {
  move: Move;
  visits: number;
  /** Premio medio (0..1, più alto è meglio). */
  value: number;
  /** Vite perse attese, ricavate dal premio. */
  expectedLivesLost: number;
}

interface Node {
  move: Move | null;
  /** Giocatore che ha fatto `move`: il premio è dal suo punto di vista. */
  player: number;
  children: Map<string, Node>;
  visits: number;
  available: number;
  total: number;
}

function newNode(move: Move | null, player: number): Node {
  return { move, player, children: new Map(), visits: 0, available: 0, total: 0 };
}

/**
 * Premio di fine round per ciascun giocatore, in [0,1].
 * Conta le vite perse (oltre le vite rimaste non conta più) e penalizza
 * l'eliminazione come una vita in più.
 */
export function roundReward(state: GameState, p: number): number {
  const start = state.livesAtRoundStart[p];
  const lost = Math.min(state.roundLivesLost[p], start);
  const eliminated = state.roundLivesLost[p] >= start ? 1 : 0;
  return 1 - (lost + eliminated) / 4;
}

function rewardToLivesLost(value: number): number {
  return (1 - value) * 4;
}

function rootSearchMoves(obs: Observation): Move[] {
  const moves = legalMovesObs(obs);
  if (obs.phase !== 'play') return moves;
  const need = (obs.declarations[obs.me] ?? 0) - obs.tricksWon[obs.me];
  return pruneLastAce(moves, obs.handSizes[obs.me], need);
}

function roundInProgress(s: GameState): boolean {
  return s.phase === 'declare' || s.phase === 'play';
}

export function ismctsSearch(
  obs: Observation,
  rng: Rng,
  options: Partial<IsmctsOptions> = {},
): MoveStats[] {
  const opts = { ...DEFAULT_ISMCTS, ...options };
  const rootMoves = rootSearchMoves(obs);
  if (rootMoves.length === 0) throw new Error('Nessuna mossa legale per me');

  const sample =
    opts.inference === false ? () => sampleState(obs, rng) : makeSampler(obs, rng, opts.inference);
  const root = newNode(null, -1);
  const path: Node[] = [];

  for (let it = 0; it < opts.iterations; it++) {
    const state = sample();
    let node = root;
    path.length = 0;

    // Selezione + espansione
    while (roundInProgress(state)) {
      if (opts.opponentModel === 'policy' && state.toMove !== obs.me) {
        const m =
          rng() < opts.rolloutEpsilon
            ? pick(rng, searchMoves(state))
            : policyMove(state, state.toMove, opts.policy);
        const k = moveKey(m);
        let child = node.children.get(k);
        if (!child) {
          child = newNode(m, state.toMove);
          node.children.set(k, child);
        }
        applyMove(state, m);
        node = child;
        continue;
      }

      const legal = searchMoves(state);
      const untried: Move[] = [];
      let bestChild: Node | null = null;
      let bestScore = -Infinity;

      for (const m of legal) {
        const child = node.children.get(moveKey(m));
        if (!child) {
          untried.push(m);
          continue;
        }
        child.available++;
        const score =
          child.total / child.visits +
          opts.exploration * Math.sqrt(Math.log(child.available) / child.visits);
        if (score > bestScore) {
          bestScore = score;
          bestChild = child;
        }
      }

      if (untried.length > 0) {
        const m = pick(rng, untried);
        const child = newNode(m, state.toMove);
        child.available = 1;
        node.children.set(moveKey(m), child);
        applyMove(state, m);
        path.push(child);
        break;
      }

      applyMove(state, bestChild!.move!);
      node = bestChild!;
      path.push(node);
    }

    // Valutazione: risoluzione esatta nei finali, altrimenti simulazione
    let rewards: number[] | null = null;
    if (state.phase === 'play' && cardsInHands(state) <= opts.exactBelow) {
      rewards = solveExact(state);
    } else {
      while (roundInProgress(state)) {
        const move =
          rng() < opts.rolloutEpsilon
            ? pick(rng, searchMoves(state))
            : policyMove(state, state.toMove, opts.policy);
        applyMove(state, move);
      }
    }

    // Retropropagazione
    for (const n of path) {
      n.visits++;
      n.total += rewards ? rewards[n.player] : roundReward(state, n.player);
    }
  }

  const stats: MoveStats[] = [];
  for (const m of rootMoves) {
    const child = root.children.get(moveKey(m));
    const visits = child?.visits ?? 0;
    const value = visits > 0 ? child!.total / visits : 0;
    stats.push({ move: m, visits, value, expectedLivesLost: rewardToLivesLost(value) });
  }
  stats.sort((a, b) => b.visits - a.visits);
  return stats;
}

/** Mossa scelta: la più visitata ("robust child"). */
export function ismctsMove(obs: Observation, rng: Rng, options: Partial<IsmctsOptions> = {}): Move {
  const legal = rootSearchMoves(obs);
  if (legal.length === 1) return legal[0];
  return ismctsSearch(obs, rng, options)[0].move;
}
