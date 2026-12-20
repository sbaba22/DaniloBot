/**
 * Benchmark a coppie: lo stesso round (stesse carte, stesso mazziere) viene
 * giocato due volte, una con il bot A e una con il bot B nello stesso posto,
 * contro gli stessi avversari. La differenza di vite perse misura chi è più
 * forte con molto meno rumore delle partite intere.
 */

import { playRound } from './arena';
import { botFromSpec } from './bots';
import { mulberry32, randInt } from './rng';
import { cloneState, newGame, startRound } from './rules';

export interface PairedTask {
  seed: number;
  numPlayers: number;
  a: string;
  b: string;
  opp: string;
}

export interface PairedResult {
  seed: number;
  cards: number;
  lostA: number;
  lostB: number;
}

export function runPairedRound(task: PairedTask): PairedResult {
  const rng = mulberry32(task.seed);
  const n = task.numPlayers;
  const state = newGame(n, rng, { dealer: randInt(rng, n) });
  state.roundIndex = randInt(rng, 6);
  startRound(state, rng);
  const seat = randInt(rng, n);

  const opp = botFromSpec(task.opp);
  const lineup = (spec: string) =>
    Array.from({ length: n }, (_, p) => (p === seat ? botFromSpec(spec) : opp));

  const sA = cloneState(state);
  playRound(sA, lineup(task.a), mulberry32(task.seed * 7919 + 1));
  const sB = cloneState(state);
  playRound(sB, lineup(task.b), mulberry32(task.seed * 7919 + 2));

  return {
    seed: task.seed,
    cards: state.cardsPerPlayer,
    lostA: sA.roundLivesLost[seat],
    lostB: sB.roundLivesLost[seat],
  };
}
