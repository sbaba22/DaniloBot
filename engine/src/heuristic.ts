/**
 * Politica euristica semplice.
 *
 * Usata (1) come bot di riferimento e (2) come politica veloce per le
 * simulazioni dentro la ricerca. Lavora su un GameState completo ma legge
 * SOLO ciò che il giocatore `p` può sapere: la propria mano (o, nel round da
 * 1 carta, le carte altrui), le dichiarazioni e le carte uscite.
 */

import { ACE_OF_COINS, Card, NUM_CARDS, playStrength } from './cards';
import {
  GameState,
  Move,
  aliveCount,
  legalDeclarations,
  legalPlays,
} from './rules';

/** Carte che `p` non ha visto (né in mano né uscite). */
function unseenFor(state: GameState, p: number): boolean[] {
  const seen = new Array<boolean>(NUM_CARDS).fill(false);
  for (const c of state.hands[p]) seen[c] = true;
  for (const t of state.completedTricks) for (const pc of t) seen[pc.card] = true;
  for (const pc of state.trick) seen[pc.card] = true;
  return seen.map((s) => !s);
}

/** Probabilità approssimata che `card` non venga battuta da `opponents` carte a caso. */
function holdProbability(card: Card, unseen: boolean[], opponents: number): number {
  if (opponents <= 0) return 1;
  let weaker = 0;
  let total = 0;
  for (let c = 0; c < NUM_CARDS; c++) {
    if (!unseen[c]) continue;
    total++;
    if (c !== ACE_OF_COINS && c < card) weaker++;
  }
  if (total === 0) return 1;
  return Math.pow(weaker / total, opponents);
}

function closestLegal(target: number, legal: number[]): number {
  let best = legal[0];
  for (const n of legal) {
    if (Math.abs(n - target) < Math.abs(best - target)) best = n;
  }
  return best;
}

/** Prese attese dal giocatore `p` in base alla sua mano (round normali). */
export function expectedTricks(state: GameState, p: number): number {
  const unseen = unseenFor(state, p);
  const opponents = aliveCount(state.alive) - 1;
  let expected = 0;
  for (const c of state.hands[p]) {
    // L'Asso di Denari è flessibile: vale "mezza presa" perché può aggiustare il conto.
    expected += c === ACE_OF_COINS ? 0.5 : holdProbability(c, unseen, opponents);
  }
  return expected;
}

/**
 * Round da 1 carta: probabilità che la carta (sconosciuta) di `p` prenda,
 * in base alle carte altrui che `p` vede.
 */
export function oneCardWinProbability(state: GameState, p: number): number {
  const seen = new Set<Card>();
  let maxOther = -1;
  let aceHolder = -1;
  for (let q = 0; q < state.numPlayers; q++) {
    if (q === p || !state.alive[q]) continue;
    const c = state.hands[q][0];
    seen.add(c);
    if (c === ACE_OF_COINS) aceHolder = q;
    else maxOther = Math.max(maxOther, c);
  }
  let total = 0;
  let higher = 0;
  for (let c = 0; c < NUM_CARDS; c++) {
    if (seen.has(c)) continue;
    total++;
    if (c !== ACE_OF_COINS && c > maxOther) higher++;
  }
  let pWin = total > 0 ? higher / total : 0;
  if (aceHolder >= 0) {
    const d = state.declarations[aceHolder];
    if (d === 1) pWin = 0;
    else if (d === null) pWin *= 0.5;
  }
  return pWin;
}

export function heuristicDeclare(state: GameState, p: number): number {
  if (state.cardsPerPlayer === 1) return oneCardWinProbability(state, p) > 0.5 ? 1 : 0;
  return closestLegal(expectedTricks(state, p), legalDeclarations(state));
}

export function heuristicPlay(state: GameState, p: number): Move {
  const hand = state.hands[p];
  const moves = legalPlays(hand);
  if (moves.length === 1) return moves[0];

  const need = (state.declarations[p] ?? 0) - state.tricksWon[p];
  const trick = state.trick;
  let best = -Infinity;
  for (const pc of trick) best = Math.max(best, playStrength(pc.card, pc.aceHigh));
  const playersAfter = aliveCount(state.alive) - trick.length - 1;
  const unseen = unseenFor(state, p);

  const strength = (m: Move & { type: 'play' }) => playStrength(m.card, m.aceHigh);
  const plays = moves as (Move & { type: 'play' })[];
  const nonAce = plays.filter((m) => m.card !== ACE_OF_COINS).sort((a, b) => a.card - b.card);
  const aceHigh = plays.find((m) => m.card === ACE_OF_COINS && m.aceHigh);
  const aceLow = plays.find((m) => m.card === ACE_OF_COINS && !m.aceHigh);

  if (need > 0) {
    // Voglio prendere.
    const winning = nonAce.filter((m) => strength(m) > best);
    if (winning.length === 0) {
      if (aceHigh && (need >= hand.length || nonAce.length === 0)) return aceHigh;
      if (aceHigh && playersAfter === 0) return aceHigh;
      return nonAce[0] ?? aceLow!;
    }
    if (playersAfter === 0) return winning[0]; // ultimo: vinco con la minima utile
    const safe = winning.filter((m) => holdProbability(m.card, unseen, playersAfter) >= 0.6);
    if (safe.length > 0) return safe[0];
    if (aceHigh && need >= hand.length) return aceHigh;
    return winning[winning.length - 1];
  }

  // Non voglio prendere (contratto raggiunto o superato).
  if (trick.length === 0) {
    return nonAce[0] ?? aceLow!;
  }
  const losing = nonAce.filter((m) => strength(m) < best);
  if (losing.length > 0) return losing[losing.length - 1]; // scarico la più alta che perde
  if (aceLow) return aceLow;
  return nonAce[0];
}

export function heuristicMove(state: GameState, p: number): Move {
  if (state.phase === 'declare') return { type: 'declare', n: heuristicDeclare(state, p) };
  return heuristicPlay(state, p);
}

/**
 * Euristica di gioco v2.
 * - distingue le carte "sicure" (battono tutto ciò che non ho visto);
 * - se devo prendere una mano che non voglio, scarico la carta più alta;
 * - se ho abbastanza carte sicure per il mio contratto, cerco di perdere
 *   con le altre e tengo le sicure per dopo.
 */
export function heuristicPlayV2(state: GameState, p: number): Move {
  const hand = state.hands[p];
  const moves = legalPlays(hand) as (Move & { type: 'play' })[];
  if (moves.length === 1) return moves[0];

  const need = (state.declarations[p] ?? 0) - state.tricksWon[p];
  const remaining = hand.length;
  const trick = state.trick;
  let best = -Infinity;
  for (const pc of trick) best = Math.max(best, playStrength(pc.card, pc.aceHigh));
  const playersAfter = aliveCount(state.alive) - trick.length - 1;
  const unseen = unseenFor(state, p);

  let strongestUnseen = -1;
  for (let c = NUM_CARDS - 1; c >= 0; c--) {
    if (unseen[c] && c !== ACE_OF_COINS) {
      strongestUnseen = c;
      break;
    }
  }
  const aceOut = unseen[ACE_OF_COINS] && playersAfter > 0;
  const isSure = (c: Card) => c > best && (playersAfter === 0 || (c > strongestUnseen && !aceOut));

  const nonAce = moves.filter((m) => m.card !== ACE_OF_COINS).sort((a, b) => a.card - b.card);
  const aceHigh = moves.find((m) => m.card === ACE_OF_COINS && m.aceHigh);
  const aceLow = moves.find((m) => m.card === ACE_OF_COINS && !m.aceHigh);
  const winning = nonAce.filter((m) => m.card > best);
  const losing = nonAce.filter((m) => m.card < best);
  const lowest = () => nonAce[0] ?? aceLow!;

  // Non voglio altre prese.
  if (need <= 0) {
    if (trick.length === 0) return lowest();
    if (losing.length > 0) return losing[losing.length - 1];
    if (aceLow) return aceLow;
    if (playersAfter === 0) return nonAce[nonAce.length - 1]; // la prendo comunque: scarico la più alta
    return nonAce[0];
  }

  // Devo prendere tutte le mani rimaste.
  if (need >= remaining) {
    if (playersAfter === 0) return winning[0] ?? aceHigh ?? nonAce[0];
    const sure = winning.filter((m) => isSure(m.card));
    if (sure.length > 0) return sure[0];
    if (aceHigh) return aceHigh;
    return winning[winning.length - 1] ?? nonAce[nonAce.length - 1];
  }

  // Me ne servono alcune ma non tutte.
  const sureCards = nonAce.filter((m) => isSure(m.card));
  const sureCount = sureCards.length + (aceHigh ? 1 : 0);

  if (sureCount >= need) {
    // Le prese che mi servono le faccio dopo con le carte sicure: ora provo a perdere.
    const nonSure = nonAce.filter((m) => !isSure(m.card));
    if (nonSure.length === 0) return sureCards[0] ?? aceHigh!;
    if (trick.length === 0) return nonSure[0];
    const losingNonSure = nonSure.filter((m) => m.card < best);
    if (losingNonSure.length > 0) return losingNonSure[losingNonSure.length - 1];
    if (playersAfter === 0) return nonSure[nonSure.length - 1];
    return nonSure[0];
  }

  if (playersAfter === 0) return winning[0] ?? lowest();
  if (trick.length === 0) {
    const top = nonAce[nonAce.length - 1];
    if (top && holdProbability(top.card, unseen, playersAfter) >= 0.5) return top;
    return lowest();
  }
  const safe = winning.filter((m) => holdProbability(m.card, unseen, playersAfter) >= 0.55);
  if (safe.length > 0) return safe[0];
  const top = winning[winning.length - 1];
  if (top && holdProbability(top.card, unseen, playersAfter) >= 0.3) return top;
  return lowest();
}

export type PolicyVersion = 1 | 2;

export function policyMove(state: GameState, p: number, version: PolicyVersion): Move {
  if (state.phase === 'declare') return { type: 'declare', n: heuristicDeclare(state, p) };
  return version === 2 ? heuristicPlayV2(state, p) : heuristicPlay(state, p);
}
