/**
 * Risolutore esatto della fase di gioco a carte scoperte (ricerca "max^n").
 *
 * Dato uno stato completo (tutte le mani note), ogni giocatore sceglie la
 * giocata che massimizza il proprio premio di fine round. Usato nei finali,
 * quando restano poche carte, al posto della simulazione euristica.
 *
 * Ottimizzazioni:
 * - memoizzazione delle posizioni;
 * - carte equivalenti: due carte della stessa mano senza nessun'altra carta
 *   ancora in gioco tra loro portano allo stesso risultato, se ne prova una.
 */

import { ACE_OF_COINS, Card } from './cards';
import { GameState, Move, applyMove, cloneState } from './rules';

export function roundRewards(state: GameState): number[] {
  const out: number[] = [];
  for (let p = 0; p < state.numPlayers; p++) {
    const start = state.livesAtRoundStart[p];
    const lost = Math.min(state.roundLivesLost[p], start);
    const eliminated = start > 0 && state.roundLivesLost[p] >= start ? 1 : 0;
    out.push(1 - (lost + eliminated) / 4);
  }
  return out;
}

export function cardsInHands(state: GameState): number {
  let n = 0;
  for (const h of state.hands) n += h.length;
  return n;
}

function positionKey(s: GameState): string {
  let k = `${s.toMove}|`;
  for (const h of s.hands) k += h.slice().sort((a, b) => a - b).join(',') + ';';
  k += '|';
  for (const pc of s.trick) k += `${pc.card}${pc.aceHigh ? 'h' : ''},`;
  k += '|' + s.tricksWon.join(',');
  return k;
}

/** Giocate da provare, escludendo le carte equivalenti. */
function candidateMoves(s: GameState): Move[] {
  const p = s.toMove;
  const hand = s.hands[p].slice().sort((a, b) => a - b);
  const others = new Set<Card>();
  for (let q = 0; q < s.numPlayers; q++) if (q !== p) for (const c of s.hands[q]) others.add(c);
  for (const pc of s.trick) others.add(pc.card);

  const moves: Move[] = [];
  let prev: Card | null = null;
  for (const card of hand) {
    if (card === ACE_OF_COINS) {
      moves.push({ type: 'play', card, aceHigh: true });
      moves.push({ type: 'play', card, aceHigh: false });
      prev = null;
      continue;
    }
    if (prev !== null) {
      let gap = false;
      for (let c = prev + 1; c < card; c++) {
        if (others.has(c)) {
          gap = true;
          break;
        }
      }
      if (!gap) {
        prev = card;
        continue; // equivalente alla precedente
      }
    }
    moves.push({ type: 'play', card, aceHigh: false });
    prev = card;
  }
  return moves;
}

function solve(s: GameState, memo: Map<string, number[]>): number[] {
  if (s.phase !== 'play') return roundRewards(s);
  const key = positionKey(s);
  const cached = memo.get(key);
  if (cached) return cached;

  const p = s.toMove;
  let best: number[] | null = null;
  for (const m of candidateMoves(s)) {
    const child = cloneState(s);
    applyMove(child, m);
    const v = solve(child, memo);
    if (best === null || v[p] > best[p]) best = v;
  }
  memo.set(key, best!);
  return best!;
}

/** Premi di fine round con gioco ottimo a carte scoperte. */
export function solveExact(state: GameState): number[] {
  return solve(state, new Map());
}
