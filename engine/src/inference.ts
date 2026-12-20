/**
 * Deduzione delle carte nascoste.
 *
 * Le dichiarazioni e le giocate degli avversari dicono qualcosa sulle loro
 * carte. Per sfruttarlo:
 *   1. si generano molte distribuzioni compatibili con l'osservazione;
 *   2. per ciascuna si "rigioca" il round dall'inizio e si calcola quanto
 *      sarebbero state probabili le azioni osservate degli avversari se
 *      avessero davvero avuto quelle carte (modello dell'avversario);
 *   3. la ricerca pesca le distribuzioni in proporzione a quel peso.
 *
 * Il modello dell'avversario è volutamente "morbido": un giocatore tende a
 * dichiarare vicino alle prese attese e a giocare come l'euristica, ma con
 * ampio margine di errore, perché le persone reali non sono prevedibili.
 */

import { Observation, sampleState } from './observation';
import { expectedTricks, heuristicPlay, oneCardWinProbability } from './heuristic';
import {
  GameState,
  Move,
  PlayedCard,
  applyMove,
  cloneState,
  legalDeclarations,
  legalPlays,
  nextAlive,
} from './rules';
import { Rng } from './rng';

export interface InferenceOptions {
  /** Distribuzioni candidate da generare. */
  poolSize: number;
  /** Quanto le dichiarazioni seguono le prese attese (più alto = più "fiducia"). */
  declarationSharpness: number;
  /** Probabilità che una giocata sia "a caso" invece che euristica. */
  playNoise: number;
}

export const DEFAULT_INFERENCE: InferenceOptions = {
  poolSize: 400,
  declarationSharpness: 1.5,
  playNoise: 0.4,
};

/** Probabilità che `p` dichiari `d` nello stato `state` (modello dell'avversario). */
export function declarationLikelihood(
  state: GameState,
  p: number,
  d: number,
  opts: InferenceOptions,
): number {
  if (state.cardsPerPlayer === 1) {
    const pWin = oneCardWinProbability(state, p);
    const p1 = 0.05 + 0.9 * pWin;
    return d === 1 ? p1 : 1 - p1;
  }
  const expected = expectedTricks(state, p);
  const legal = legalDeclarations(state);
  let total = 0;
  let mine = 0;
  for (const n of legal) {
    const w = Math.exp(-opts.declarationSharpness * (n - expected) ** 2);
    total += w;
    if (n === d) mine = w;
  }
  return total > 0 ? mine / total : 0;
}

/** Probabilità che `p` giochi `move` nello stato `state` (modello dell'avversario). */
export function playLikelihood(
  state: GameState,
  p: number,
  move: Move & { type: 'play' },
  opts: InferenceOptions,
): number {
  const legal = legalPlays(state.hands[p]);
  if (legal.length <= 1) return 1;
  const h = heuristicPlay(state, p) as Move & { type: 'play' };
  const same = h.card === move.card && h.aceHigh === move.aceHigh;
  return (same ? 1 - opts.playNoise : 0) + opts.playNoise / legal.length;
}

interface HistoryAction {
  player: number;
  move: Move;
}

/** Ricostruisce in ordine le azioni del round osservate finora. */
export function roundHistory(obs: Observation): HistoryAction[] {
  const actions: HistoryAction[] = [];
  let p = nextAlive(obs.alive, obs.dealer);
  for (;;) {
    const d = obs.declarations[p];
    if (d === null) break;
    actions.push({ player: p, move: { type: 'declare', n: d } });
    if (p === obs.dealer) break;
    p = nextAlive(obs.alive, p);
  }
  const plays: PlayedCard[] = [...obs.completedTricks.flat(), ...obs.trick];
  for (const pc of plays) {
    actions.push({ player: pc.player, move: { type: 'play', card: pc.card, aceHigh: pc.aceHigh } });
  }
  return actions;
}

/** Stato a inizio round con le mani iniziali ricostruite da una determinizzazione. */
function roundStart(sample: GameState, obs: Observation): GameState {
  const s = cloneState(sample);
  for (const pc of [...obs.completedTricks.flat(), ...obs.trick]) s.hands[pc.player].push(pc.card);
  s.declarations = Array(obs.numPlayers).fill(null);
  s.tricksWon = Array(obs.numPlayers).fill(0);
  s.trick = [];
  s.completedTricks = [];
  s.phase = 'declare';
  s.toMove = nextAlive(obs.alive, obs.dealer);
  return s;
}

/** Log-verosimiglianza delle azioni avversarie osservate, data una determinizzazione. */
export function logLikelihood(
  sample: GameState,
  obs: Observation,
  history: HistoryAction[],
  opts: InferenceOptions,
): number {
  const s = roundStart(sample, obs);
  let ll = 0;
  for (const { player, move } of history) {
    if (player !== obs.me) {
      const l =
        move.type === 'declare'
          ? declarationLikelihood(s, player, move.n, opts)
          : playLikelihood(s, player, move, opts);
      ll += Math.log(Math.max(l, 1e-12));
    }
    applyMove(s, move);
  }
  return ll;
}

/**
 * Restituisce un generatore di determinizzazioni pesate dalla deduzione.
 * Se non c'è nessuna azione avversaria da cui dedurre, campiona uniforme.
 */
export function makeSampler(
  obs: Observation,
  rng: Rng,
  options: Partial<InferenceOptions> = {},
): () => GameState {
  const opts = { ...DEFAULT_INFERENCE, ...options };
  const history = roundHistory(obs);
  if (!history.some((a) => a.player !== obs.me)) return () => sampleState(obs, rng);

  const pool: GameState[] = [];
  const logW: number[] = [];
  for (let i = 0; i < opts.poolSize; i++) {
    const s = sampleState(obs, rng);
    pool.push(s);
    logW.push(logLikelihood(s, obs, history, opts));
  }
  const max = Math.max(...logW);
  const cum = new Float64Array(pool.length);
  let acc = 0;
  for (let i = 0; i < pool.length; i++) {
    acc += Math.exp(logW[i] - max);
    cum[i] = acc;
  }
  return () => {
    const r = rng() * acc;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return cloneState(pool[lo]);
  };
}
