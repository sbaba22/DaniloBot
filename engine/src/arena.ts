import { Bot } from './bots';
import { observe } from './observation';
import { GameState, applyMove, newGame, nextRound } from './rules';
import { Rng } from './rng';

export interface GameResult {
  winner: number;
  rounds: number;
  /** Vite perse in totale da ciascun posto. */
  livesLost: number[];
  /** Round giocati da ciascun posto. */
  roundsPlayed: number[];
}

const MAX_ROUNDS = 500;

export function playGame(bots: Bot[], rng: Rng, dealer = 0): GameResult {
  const n = bots.length;
  const state = newGame(n, rng, { dealer });
  const livesLost = Array(n).fill(0);
  const roundsPlayed = Array(n).fill(0);
  let rounds = 0;

  for (;;) {
    while (state.phase === 'declare' || state.phase === 'play') {
      const p = state.toMove;
      applyMove(state, bots[p].choose(observe(state, p), rng));
    }
    rounds++;
    for (let p = 0; p < n; p++) {
      if (state.livesAtRoundStart[p] > 0 && state.declarations[p] !== null) {
        roundsPlayed[p]++;
        livesLost[p] += state.roundLivesLost[p];
      }
    }
    if (state.phase === 'gameOver') break;
    if (rounds >= MAX_ROUNDS) throw new Error('Partita troppo lunga');
    nextRound(state, rng);
  }

  return { winner: state.winner!, rounds, livesLost, roundsPlayed };
}

/** Gioca il round corrente fino alla fine (lo stato viene modificato). */
export function playRound(state: GameState, bots: Bot[], rng: Rng): void {
  while (state.phase === 'declare' || state.phase === 'play') {
    const p = state.toMove;
    applyMove(state, bots[p].choose(observe(state, p), rng));
  }
}
