/**
 * Carte.
 *
 * Non esiste obbligo di rispondere al seme: ogni carta ha una forza assoluta.
 * Per questo una carta è semplicemente un intero 0..39 ordinato per forza
 * crescente:
 *
 *   0..9   Bastoni  (Asso .. Re)
 *   10..19 Spade
 *   20..29 Coppe
 *   30..39 Denari   (30 = Asso di Denari, carta speciale)
 *
 * L'Asso di Denari, quando giocato, viene dichiarato alto (batte tutto)
 * o basso (perde contro tutto).
 */

export type Card = number;

export const NUM_CARDS = 40;
export const ACE_OF_COINS: Card = 30;

export const SUITS = ['Bastoni', 'Spade', 'Coppe', 'Denari'] as const;
export const RANKS = [
  'Asso', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Fante', 'Cavallo', 'Re',
] as const;

const SUIT_CODES = ['B', 'S', 'C', 'D'];
const RANK_CODES = ['A', '2', '3', '4', '5', '6', '7', 'F', 'C', 'R'];

export const suitOf = (c: Card): number => Math.floor(c / 10);
export const rankOf = (c: Card): number => c % 10;
export const makeCard = (suit: number, rank: number): Card => suit * 10 + rank;

/** Forza effettiva di una carta giocata, usata per decidere chi prende. */
export function playStrength(card: Card, aceHigh: boolean): number {
  if (card === ACE_OF_COINS) return aceHigh ? 100 : -1;
  return card;
}

export function cardName(c: Card): string {
  return `${RANKS[rankOf(c)]} di ${SUITS[suitOf(c)]}`;
}

/** Codice breve: rango (A,2-7,F,C,R) + seme (B,S,C,D). Es. "RD" = Re di Denari. */
export function cardCode(c: Card): string {
  return RANK_CODES[rankOf(c)] + SUIT_CODES[suitOf(c)];
}

export function parseCard(code: string): Card {
  const s = code.trim().toUpperCase();
  if (s.length !== 2) throw new Error(`Carta non valida: "${code}"`);
  const rank = RANK_CODES.indexOf(s[0]);
  const suit = SUIT_CODES.indexOf(s[1]);
  if (rank < 0 || suit < 0) throw new Error(`Carta non valida: "${code}"`);
  return makeCard(suit, rank);
}

export function fullDeck(): Card[] {
  return Array.from({ length: NUM_CARDS }, (_, i) => i);
}
