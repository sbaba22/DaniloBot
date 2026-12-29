/**
 * Observation: tutto ciò che un giocatore conosce in un dato momento.
 * È l'unico input dei bot: un bot non vede mai lo stato completo.
 *
 * Il futuro advisor / app costruirà una Observation dalle informazioni inserite
 * dall'utente, senza bisogno di uno stato completo.
 */

import { Card, fullDeck } from './cards';
import {
  GameState,
  Move,
  MoveContext,
  Phase,
  PlayedCard,
  legalDeclarations,
  legalPlays,
} from './rules';
import { Rng, shuffle } from './rng';

export interface Observation {
  me: number;
  numPlayers: number;
  lives: number[];
  alive: boolean[];
  livesAtRoundStart: number[];
  dealer: number;
  roundIndex: number;
  cardsPerPlayer: number;
  /** Carte note per ciascun giocatore; null = sconosciute a me. */
  knownHands: (Card[] | null)[];
  handSizes: number[];
  declarations: (number | null)[];
  tricksWon: number[];
  trick: PlayedCard[];
  completedTricks: PlayedCard[][];
  toMove: number;
  phase: Phase;
  /** Vite perse nell'ultimo round concluso (per il riepilogo). */
  roundLivesLost: number[];
  winner: number | null;
}

export function observe(state: GameState, me: number): Observation {
  const oneCard = state.cardsPerPlayer === 1;
  const knownHands = state.hands.map((hand, p) => {
    if (!state.alive[p]) return [];
    // Round da 1 carta: vedo le carte altrui, la mia la vedo solo quando la gioco.
    const visible = oneCard
      ? p !== me || (state.phase === 'play' && state.toMove === me)
      : p === me;
    return visible ? hand.slice() : null;
  });
  return {
    me,
    numPlayers: state.numPlayers,
    lives: state.lives.slice(),
    alive: state.alive.slice(),
    livesAtRoundStart: state.livesAtRoundStart.slice(),
    dealer: state.dealer,
    roundIndex: state.roundIndex,
    cardsPerPlayer: state.cardsPerPlayer,
    knownHands,
    handSizes: state.hands.map((h) => h.length),
    declarations: state.declarations.slice(),
    tricksWon: state.tricksWon.slice(),
    trick: state.trick.slice(),
    completedTricks: state.completedTricks.slice(),
    toMove: state.toMove,
    phase: state.phase,
    roundLivesLost: state.roundLivesLost.slice(),
    winner: state.winner,
  };
}

/** Aggiunge le mani di questi posti: per un eliminato a cui le hanno mostrate. */
export function revealHands(obs: Observation, state: GameState, seats: number[]): Observation {
  return { ...obs, knownHands: obs.knownHands.map((h, p) => (seats.includes(p) ? state.hands[p].slice() : h)) };
}

export function legalMovesObs(obs: Observation): Move[] {
  if (obs.toMove !== obs.me) return [];
  if (obs.phase === 'declare') {
    return legalDeclarations(obs as MoveContext).map((n) => ({ type: 'declare', n }));
  }
  if (obs.phase === 'play') {
    const hand = obs.knownHands[obs.me];
    if (!hand) throw new Error('La mia mano non è nota');
    return legalPlays(hand);
  }
  return [];
}

/** Carte già uscite in questo round (prese completate + presa in corso). */
export function playedCards(obs: Pick<Observation, 'completedTricks' | 'trick'>): Card[] {
  const out: Card[] = [];
  for (const t of obs.completedTricks) for (const pc of t) out.push(pc.card);
  for (const pc of obs.trick) out.push(pc.card);
  return out;
}

/** Carte che potrebbero trovarsi nelle mani sconosciute. */
export function unseenCards(obs: Observation): Card[] {
  const seen = new Set<Card>(playedCards(obs));
  for (const h of obs.knownHands) if (h) for (const c of h) seen.add(c);
  return fullDeck().filter((c) => !seen.has(c));
}

/**
 * Determinizzazione: genera uno stato completo compatibile con l'osservazione,
 * distribuendo a caso le carte non viste.
 * (Per ora uniforme; in futuro pesato dalle dichiarazioni e dalle giocate.)
 */
export function sampleState(obs: Observation, rng: Rng): GameState {
  const pool = shuffle(unseenCards(obs), rng);
  let k = 0;
  const hands = obs.knownHands.map((h, p) => {
    if (h) return h.slice();
    const size = obs.handSizes[p];
    const hand = pool.slice(k, k + size);
    k += size;
    if (hand.length !== size) throw new Error('Osservazione incoerente: carte insufficienti');
    return hand;
  });
  return {
    numPlayers: obs.numPlayers,
    lives: obs.lives.slice(),
    alive: obs.alive.slice(),
    livesAtRoundStart: obs.livesAtRoundStart.slice(),
    roundLivesLost: Array(obs.numPlayers).fill(0),
    dealer: obs.dealer,
    roundIndex: obs.roundIndex,
    cardsPerPlayer: obs.cardsPerPlayer,
    hands,
    declarations: obs.declarations.slice(),
    tricksWon: obs.tricksWon.slice(),
    trick: obs.trick.slice(),
    completedTricks: obs.completedTricks.slice(),
    toMove: obs.toMove,
    phase: obs.phase,
    winner: null,
  };
}
