/**
 * Formato del registro delle partite, condiviso da app e server.
 *
 * Si salvano dati completi (ogni round: mazziere, mani iniziali,
 * dichiarazioni, prese, vite perse) così che classifiche e campionati si
 * possano calcolare in qualunque modo in futuro, anche con regole decise dopo.
 */

import type { EloChange } from './accounts';
import { STARTING_LIVES, type GameState } from './rules';
import { placesFromRanking } from './elo';

export interface RoundRecord {
  roundIndex: number;
  cardsPerPlayer: number;
  dealer: number;
  hands: number[][];
  declarations: (number | null)[];
  tricksWon: number[];
  livesLost: number[];
  /** Posti di persone per cui ha giocato un bot (assenti o fuori tempo), se ce ne sono. */
  substituted?: number[];
}

export interface PlayerRecord {
  name: string;
  kind: 'human' | 'bot';
  botLevel?: string;
  /** Nome utente, nelle partite classificate. */
  account?: string;
}

export interface GameRecord {
  id: string;
  version: 1;
  mode: 'bots' | 'multiplayer' | 'advisor';
  startedAt: string;
  endedAt: string | null;
  players: PlayerRecord[];
  rounds: RoundRecord[];
  winner: number | null;
  /** Campo libero per etichette future (es. "campionato 2027"). */
  tags: string[];
  /** Presente solo nelle partite classificate concluse. */
  elo?: EloChange[];
  /** Solo nella copia salvata sul dispositivo: il posto di chi giocava da qui. */
  me?: number;
}

/** Partite a cui ha partecipato un account (classificate e non). */
export function recordsOfAccount(records: GameRecord[], username: string): GameRecord[] {
  return records.filter((r) => r.players.some((p) => p.account === username));
}

/** Sessione inviata come "Authorization: Bearer ..." (stringa vuota se manca). */
export function bearerToken(authorization: string | null | undefined): string {
  return (authorization ?? '').replace(/^Bearer /, '');
}

export function newRecord(mode: GameRecord['mode'], players: PlayerRecord[]): GameRecord {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    version: 1,
    mode,
    startedAt: new Date().toISOString(),
    endedAt: null,
    players,
    rounds: [],
    winner: null,
    tags: [],
  };
}

/** Da chiamare a fine round, con le mani iniziali salvate a inizio round. */
export function roundRecord(state: GameState, initialHands: number[][]): RoundRecord {
  return {
    roundIndex: state.roundIndex,
    cardsPerPlayer: state.cardsPerPlayer,
    dealer: state.dealer,
    hands: initialHands,
    declarations: state.declarations.slice(),
    tricksWon: state.tricksWon.slice(),
    livesLost: state.roundLivesLost.slice(),
  };
}

/**
 * Ordine di arrivo ricavato dai round: gruppi di posti (indici dei giocatori),
 * dal vincitore all'ultimo; chi esce nello stesso round è a pari merito.
 * Segue le regole di fine round di rules.ts, compreso lo spareggio a oltranza
 * quando escono tutti insieme. null se la partita non è finita.
 */
export function finishingOrder(record: GameRecord): number[][] | null {
  if (record.winner === null) return null;
  const n = record.players.length;
  const lives = new Array<number>(n).fill(STARTING_LIVES);
  let alive = new Array<boolean>(n).fill(true);
  const out: number[][] = []; // dal primo eliminato
  for (const round of record.rounds) {
    const participants = alive.flatMap((a, p) => (a ? [p] : []));
    for (const p of participants) lives[p] -= round.livesLost[p] ?? 0;
    const survivors = participants.filter((p) => lives[p] > 0);
    let staying = survivors;
    if (survivors.length === 0) {
      const best = Math.max(...participants.map((p) => lives[p]));
      staying = participants.filter((p) => lives[p] === best);
      if (staying.length > 1) for (const p of staying) lives[p] = 1;
    }
    const gone = participants.filter((p) => !staying.includes(p));
    if (gone.length > 0) out.push(gone);
    alive = alive.map((_, p) => staying.includes(p));
    if (staying.length === 1) {
      out.push(staying);
      break;
    }
  }
  const order = out.reverse();
  return order.length > 0 && order[0].length === 1 && order[0][0] === record.winner ? order : null;
}

/**
 * Piazzamenti dei soli giocatori con un account (i bot e chi giocava senza
 * account restano fuori, l'ordine tra gli altri resta quello vero).
 */
export function accountPlacings(record: GameRecord): { account: string; place: number }[] | null {
  const order = finishingOrder(record);
  if (!order) return null;
  const groups = order
    .map((g) => g.flatMap((p) => (record.players[p].kind === 'human' && record.players[p].account ? [record.players[p].account!] : [])))
    .filter((g) => g.length > 0);
  return [...placesFromRanking(groups)].map(([account, place]) => ({ account, place }));
}
