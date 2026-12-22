/**
 * Messaggi tra app e server nel multiplayer (via WebSocket, in JSON).
 *
 * Il server tiene lo stato completo della partita e invia a ogni giocatore
 * solo la sua Observation: nessuno riceve le carte altrui.
 *
 * Connessione: il client si collega a /ws?room=CODICE. Per creare una stanza
 * chiede prima un codice libero con GET /api/new-room, poi invia 'create'.
 */

import type { EloChange } from './accounts';
import type { Observation } from './observation';
import type { GameRecord } from './records';
import type { Move } from './rules';

export type BotLevelId = 'facile' | 'medio' | 'difficile';

export interface RoomSettings {
  numPlayers: number;
  /** Suggerimenti permessi a tutti (deciso da chi crea la stanza). */
  hints: boolean;
  botLevel: BotLevelId;
  /** Partita classificata: solo umani con account, niente suggerimenti, conta per l'Elo. */
  ranked?: boolean;
}

export interface LobbyPlayer {
  name: string;
  connected: boolean;
  isHost: boolean;
  /** Solo nelle partite classificate. */
  elo?: number;
}

export type ClientMessage =
  | { t: 'create'; name: string; settings: RoomSettings; session?: string }
  | { t: 'join'; name: string; session?: string }
  | { t: 'rejoin'; token: string }
  | { t: 'start' }
  | { t: 'move'; move: Move }
  | { t: 'nextRound' }
  | { t: 'leave' };

export type ServerMessage =
  | { t: 'joined'; code: string; seat: number; token: string }
  | { t: 'lobby'; code: string; settings: RoomSettings; players: LobbyPlayer[]; you: number }
  | {
      t: 'game';
      code: string;
      settings: RoomSettings;
      obs: Observation;
      names: string[];
      /** Posti giocati da un bot, anche solo finché il giocatore non rientra. */
      bots: boolean[];
      connected: boolean[];
      host: number;
      /** Tempo rimasto per la mossa (o per il prossimo round), solo nelle classificate. */
      msLeft: number | null;
      /** Variazioni di Elo, appena la classifica della partita è decisa. */
      elo: EloChange[] | null;
      /** Registro completo, a partita finita: ogni giocatore lo salva nel suo storico. */
      record?: GameRecord;
    }
  | { t: 'left' }
  | { t: 'error'; message: string };
