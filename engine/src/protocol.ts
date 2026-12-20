/**
 * Messaggi tra app e server nel multiplayer (via WebSocket, in JSON).
 *
 * Il server tiene lo stato completo della partita e invia a ogni giocatore
 * solo la sua Observation: nessuno riceve le carte altrui.
 *
 * Connessione: il client si collega a /ws?room=CODICE. Per creare una stanza
 * chiede prima un codice libero con GET /api/new-room, poi invia 'create'.
 */

import type { Observation } from './observation';
import type { Move } from './rules';

export type BotLevelId = 'facile' | 'medio' | 'difficile';

export interface RoomSettings {
  numPlayers: number;
  /** Suggerimenti permessi a tutti (deciso da chi crea la stanza). */
  hints: boolean;
  botLevel: BotLevelId;
}

export interface LobbyPlayer {
  name: string;
  connected: boolean;
  isHost: boolean;
}

export type ClientMessage =
  | { t: 'create'; name: string; settings: RoomSettings }
  | { t: 'join'; name: string }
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
      bots: boolean[];
      connected: boolean[];
      host: number;
    }
  | { t: 'left' }
  | { t: 'error'; message: string };
