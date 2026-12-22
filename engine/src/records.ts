/**
 * Formato del registro delle partite, condiviso da app e server.
 *
 * Si salvano dati completi (ogni round: mazziere, mani iniziali,
 * dichiarazioni, prese, vite perse) così che classifiche e campionati si
 * possano calcolare in qualunque modo in futuro, anche con regole decise dopo.
 */

import type { EloChange } from './accounts';
import type { GameState } from './rules';

export interface RoundRecord {
  roundIndex: number;
  cardsPerPlayer: number;
  dealer: number;
  hands: number[][];
  declarations: (number | null)[];
  tricksWon: number[];
  livesLost: number[];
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
