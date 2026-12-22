/**
 * Regole del gioco.
 *
 * - 3..6 giocatori, 3 vite a testa; a 0 vite si è eliminati.
 * - Le carte per giocatore seguono il ciclo 6,5,4,3,2,1,6,5,...
 * - Il mazziere ruota ogni round (saltando gli eliminati). Dichiara per primo
 *   il giocatore successivo al mazziere; il mazziere dichiara per ultimo.
 * - Vincolo: il totale delle dichiarazioni non può essere uguale al numero di
 *   carte (così almeno una vita si perde), tranne nel round da 1 carta.
 * - Nel round da 1 carta ognuno vede le carte degli altri ma non la propria.
 * - La prima presa la apre chi ha dichiarato per primo; ogni presa successiva
 *   la apre chi ha vinto la precedente.
 * - A fine round ognuno perde |dichiarate - fatte| vite.
 * - Se gli ultimi rimasti vengono eliminati nello stesso round vince chi ha
 *   perso meno vite; in caso di pareggio i pari continuano a oltranza (si
 *   riparte con 1 vita a testa: dettaglio da confermare).
 */

import { ACE_OF_COINS, Card, fullDeck, playStrength } from './cards';
import { Rng, shuffle } from './rng';

export const STARTING_LIVES = 3;
export const MAX_CARDS = 6;
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;

export type Move =
  | { type: 'declare'; n: number }
  | { type: 'play'; card: Card; aceHigh: boolean };

export interface PlayedCard {
  player: number;
  card: Card;
  aceHigh: boolean;
}

export type Phase = 'declare' | 'play' | 'roundOver' | 'gameOver';

export interface GameState {
  numPlayers: number;
  lives: number[];
  /** Chi partecipa al round in corso. */
  alive: boolean[];
  livesAtRoundStart: number[];
  /** Vite perse nell'ultimo round concluso. */
  roundLivesLost: number[];
  dealer: number;
  roundIndex: number;
  cardsPerPlayer: number;
  hands: Card[][];
  declarations: (number | null)[];
  tricksWon: number[];
  trick: PlayedCard[];
  completedTricks: PlayedCard[][];
  toMove: number;
  phase: Phase;
  winner: number | null;
}

export function cardsForRound(roundIndex: number): number {
  return MAX_CARDS - (roundIndex % MAX_CARDS);
}

export function moveKey(m: Move): string {
  return m.type === 'declare' ? `d${m.n}` : `p${m.card}${m.aceHigh ? 'h' : ''}`;
}

export function nextAlive(alive: readonly boolean[], from: number): number {
  const n = alive.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    if (alive[i]) return i;
  }
  throw new Error('Nessun giocatore in vita');
}

export function aliveCount(alive: readonly boolean[]): number {
  let c = 0;
  for (const a of alive) if (a) c++;
  return c;
}

export function newGame(
  numPlayers: number,
  rng: Rng,
  opts: { dealer?: number; lives?: number } = {},
): GameState {
  if (numPlayers < MIN_PLAYERS || numPlayers > MAX_PLAYERS) {
    throw new Error(`Numero di giocatori non valido: ${numPlayers}`);
  }
  const lives = opts.lives ?? STARTING_LIVES;
  const state: GameState = {
    numPlayers,
    lives: Array(numPlayers).fill(lives),
    alive: Array(numPlayers).fill(true),
    livesAtRoundStart: Array(numPlayers).fill(lives),
    roundLivesLost: Array(numPlayers).fill(0),
    dealer: opts.dealer ?? 0,
    roundIndex: 0,
    cardsPerPlayer: 0,
    hands: [],
    declarations: [],
    tricksWon: [],
    trick: [],
    completedTricks: [],
    toMove: 0,
    phase: 'declare',
    winner: null,
  };
  startRound(state, rng);
  return state;
}

/** Inizia il round corrente: distribuisce le carte e apre le dichiarazioni. */
export function startRound(state: GameState, rng: Rng): void {
  const n = state.numPlayers;
  state.cardsPerPlayer = cardsForRound(state.roundIndex);
  const deck = shuffle(fullDeck(), rng);
  state.hands = [];
  let k = 0;
  for (let p = 0; p < n; p++) {
    if (state.alive[p]) {
      state.hands.push(deck.slice(k, k + state.cardsPerPlayer));
      k += state.cardsPerPlayer;
    } else {
      state.hands.push([]);
    }
  }
  state.livesAtRoundStart = state.lives.slice();
  state.roundLivesLost = Array(n).fill(0);
  state.declarations = Array(n).fill(null);
  state.tricksWon = Array(n).fill(0);
  state.trick = [];
  state.completedTricks = [];
  state.toMove = nextAlive(state.alive, state.dealer);
  state.phase = 'declare';
}

/** Passa al round successivo (da chiamare quando phase === 'roundOver'). */
export function nextRound(state: GameState, rng: Rng): void {
  if (state.phase !== 'roundOver') throw new Error('Il round non è finito');
  state.roundIndex++;
  state.dealer = nextAlive(state.alive, state.dealer);
  startRound(state, rng);
}

/** Le informazioni minime necessarie per calcolare le mosse legali. */
export interface MoveContext {
  phase: Phase;
  cardsPerPlayer: number;
  toMove: number;
  dealer: number;
  declarations: readonly (number | null)[];
}

/** Dichiarazione vietata al giocatore di turno, o null se nessuna. */
export function forbiddenDeclaration(ctx: MoveContext): number | null {
  if (ctx.phase !== 'declare' || ctx.cardsPerPlayer === 1) return null;
  if (ctx.toMove !== ctx.dealer) return null;
  let sum = 0;
  for (const d of ctx.declarations) sum += d ?? 0;
  const f = ctx.cardsPerPlayer - sum;
  return f >= 0 ? f : null;
}

export function legalDeclarations(ctx: MoveContext): number[] {
  const forbidden = forbiddenDeclaration(ctx);
  const out: number[] = [];
  for (let n = 0; n <= ctx.cardsPerPlayer; n++) if (n !== forbidden) out.push(n);
  return out;
}

export function legalPlays(hand: readonly Card[]): Move[] {
  const out: Move[] = [];
  for (const card of hand) {
    if (card === ACE_OF_COINS) {
      out.push({ type: 'play', card, aceHigh: true });
      out.push({ type: 'play', card, aceHigh: false });
    } else {
      out.push({ type: 'play', card, aceHigh: false });
    }
  }
  return out;
}

/**
 * Se l'Asso di Denari è l'ultima carta in mano, alto o basso non è una vera
 * scelta: alto se mi manca almeno una presa, basso altrimenti (l'altra opzione
 * fa solo perdere una vita in più). La ricerca considera solo quella buona:
 * esplorare la mossa sbagliata abbasserebbe il valore stimato della linea che
 * tiene l'asso per ultimo, facendo preferire di giocarlo subito.
 */
export function pruneLastAce(moves: Move[], handSize: number, need: number): Move[] {
  if (handSize !== 1 || moves.length !== 2) return moves;
  return moves.filter((m) => m.type === 'play' && m.aceHigh === need > 0);
}

/** Mosse legali senza quelle chiaramente sbagliate (vedi pruneLastAce): per la ricerca. */
export function searchMoves(state: GameState): Move[] {
  const moves = legalMoves(state);
  if (state.phase !== 'play') return moves;
  const p = state.toMove;
  return pruneLastAce(moves, state.hands[p].length, (state.declarations[p] ?? 0) - state.tricksWon[p]);
}

export function legalMoves(state: GameState): Move[] {
  if (state.phase === 'declare') {
    return legalDeclarations(state).map((n) => ({ type: 'declare', n }));
  }
  if (state.phase === 'play') return legalPlays(state.hands[state.toMove]);
  return [];
}

/** Indice del giocatore che vince la presa. */
export function trickWinner(trick: readonly PlayedCard[]): number {
  let best = trick[0];
  let bestStrength = playStrength(best.card, best.aceHigh);
  for (let i = 1; i < trick.length; i++) {
    const s = playStrength(trick[i].card, trick[i].aceHigh);
    if (s > bestStrength) {
      best = trick[i];
      bestStrength = s;
    }
  }
  return best.player;
}

export function applyMove(state: GameState, move: Move): void {
  if (move.type === 'declare') applyDeclare(state, move.n);
  else applyPlay(state, move.card, move.aceHigh);
}

function applyDeclare(state: GameState, n: number): void {
  if (state.phase !== 'declare') throw new Error('Non è la fase delle dichiarazioni');
  if (!Number.isInteger(n) || n < 0 || n > state.cardsPerPlayer) {
    throw new Error(`Dichiarazione non valida: ${n}`);
  }
  if (n === forbiddenDeclaration(state)) {
    throw new Error(`Dichiarazione vietata: il totale non può essere ${state.cardsPerPlayer}`);
  }
  state.declarations[state.toMove] = n;
  if (state.toMove === state.dealer) {
    state.phase = 'play';
    state.toMove = nextAlive(state.alive, state.dealer);
  } else {
    state.toMove = nextAlive(state.alive, state.toMove);
  }
}

function applyPlay(state: GameState, card: Card, aceHigh: boolean): void {
  if (state.phase !== 'play') throw new Error('Non è la fase di gioco');
  const player = state.toMove;
  const hand = state.hands[player];
  const idx = hand.indexOf(card);
  if (idx < 0) throw new Error(`Il giocatore ${player} non ha la carta ${card}`);
  hand.splice(idx, 1);
  state.trick.push({ player, card, aceHigh: card === ACE_OF_COINS && aceHigh });

  if (state.trick.length < aliveCount(state.alive)) {
    state.toMove = nextAlive(state.alive, player);
    return;
  }

  const winner = trickWinner(state.trick);
  state.tricksWon[winner]++;
  state.completedTricks.push(state.trick);
  state.trick = [];
  state.toMove = winner;
  if (state.hands[winner].length === 0) endRound(state);
}

function endRound(state: GameState): void {
  const n = state.numPlayers;
  const participants: number[] = [];
  for (let p = 0; p < n; p++) {
    if (!state.alive[p]) continue;
    participants.push(p);
    const lost = Math.abs((state.declarations[p] ?? 0) - state.tricksWon[p]);
    state.roundLivesLost[p] = lost;
    state.lives[p] -= lost;
  }

  const survivors = participants.filter((p) => state.lives[p] > 0);

  if (survivors.length >= 2) {
    for (const p of participants) state.alive[p] = state.lives[p] > 0;
    state.phase = 'roundOver';
    return;
  }
  if (survivors.length === 1) {
    for (const p of participants) state.alive[p] = state.lives[p] > 0;
    state.winner = survivors[0];
    state.phase = 'gameOver';
    return;
  }

  // Tutti eliminati nello stesso round: vince chi ha perso meno vite.
  const best = Math.max(...participants.map((p) => state.lives[p]));
  const tied = participants.filter((p) => state.lives[p] === best);
  if (tied.length === 1) {
    for (const p of participants) state.alive[p] = false;
    state.alive[tied[0]] = true;
    state.winner = tied[0];
    state.phase = 'gameOver';
    return;
  }
  for (const p of participants) {
    state.alive[p] = tied.includes(p);
    if (state.alive[p]) state.lives[p] = 1;
  }
  state.phase = 'roundOver';
}

export function cloneState(s: GameState): GameState {
  return {
    numPlayers: s.numPlayers,
    lives: s.lives.slice(),
    alive: s.alive.slice(),
    livesAtRoundStart: s.livesAtRoundStart.slice(),
    roundLivesLost: s.roundLivesLost.slice(),
    dealer: s.dealer,
    roundIndex: s.roundIndex,
    cardsPerPlayer: s.cardsPerPlayer,
    hands: s.hands.map((h) => h.slice()),
    declarations: s.declarations.slice(),
    tricksWon: s.tricksWon.slice(),
    trick: s.trick.slice(),
    completedTricks: s.completedTricks.slice(),
    toMove: s.toMove,
    phase: s.phase,
    winner: s.winner,
  };
}
