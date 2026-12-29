/**
 * Messaggi tra app e server nel multiplayer (via WebSocket, in JSON).
 *
 * Il server tiene lo stato completo della partita e invia a ogni giocatore
 * solo la sua Observation: nessuno riceve le carte altrui, tranne gli eliminati
 * a cui un giocatore ha accettato di mostrarle.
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
  /**
   * Giocatori al tavolo, contando i bot che riempiono i posti vuoti. Se entrano
   * più persone il tavolo si allarga da solo. Nelle classificate non conta.
   */
  numPlayers: number;
  /** Suggerimenti permessi a tutti (deciso da chi crea la stanza). */
  hints: boolean;
  botLevel: BotLevelId;
  /** Partita classificata: solo umani con account, niente suggerimenti, conta per l'Elo. */
  ranked?: boolean;
  /** Partita di un campionato: servono gli account e alla fine viene aggiunta da sola. */
  championship?: { code: string; name: string };
}

export interface LobbyPlayer {
  name: string;
  connected: boolean;
  isHost: boolean;
  /** Solo nelle partite classificate. */
  elo?: number;
  /** Dopo una partita: non ha ancora scelto se giocare di nuovo. */
  waiting?: boolean;
}

export const CHAT_MAX_LENGTH = 200;

export interface ChatMessage {
  /** Crescente nella stanza. */
  id: number;
  name: string;
  text: string;
  /** Scritto da chi lo riceve. */
  mine: boolean;
  /** Posto al tavolo di chi l'ha scritto (assente se è uscito). */
  seat?: number;
}

/** Un eliminato (`from`) chiede di vedere le carte di chi gioca ancora (`to`). Sono posti al tavolo. */
export interface Peek {
  from: number;
  to: number;
  /** false = in attesa di risposta. */
  ok: boolean;
}

export type ClientMessage =
  /** `back`: il dorso scelto per le proprie carte (vedi cosmetics.ts). */
  | { t: 'create'; name: string; settings: RoomSettings; session?: string; back?: string }
  | { t: 'join'; name: string; session?: string; back?: string }
  | { t: 'rejoin'; token: string; back?: string }
  | { t: 'start' }
  /** L'host cambia il numero di giocatori al tavolo, in sala d'attesa. */
  | { t: 'players'; numPlayers: number }
  | { t: 'move'; move: Move }
  | { t: 'nextRound' }
  /** A partita finita: torna in sala d'attesa per giocarne un'altra. */
  | { t: 'again' }
  | { t: 'chat'; text: string }
  /** Da eliminato: chiede di vedere le carte del giocatore in quel posto. */
  | { t: 'askHand'; seat: number }
  /** Risponde a chi l'ha chiesto; `ok: false` serve anche per smettere di mostrarle. */
  | { t: 'answerHand'; seat: number; ok: boolean }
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
      /** Dorso scelto da ogni giocatore; null per i bot. */
      backs?: (string | null)[];
      host: number;
      /** Tempo rimasto per la mossa (o per il prossimo round), solo nelle classificate. */
      msLeft: number | null;
      /** Variazioni di Elo, appena la classifica della partita è decisa. */
      elo: EloChange[] | null;
      /** La partita finita è stata aggiunta al suo campionato. */
      champSaved?: boolean;
      /** Richieste di vedere le carte, fatte o ricevute da chi legge. */
      peeks?: Peek[];
      /** Registro completo, a partita finita: ogni giocatore lo salva nel suo storico. */
      record?: GameRecord;
    }
  /** Gli ultimi messaggi della chat, dal più vecchio (sostituiscono i precedenti). */
  | { t: 'chat'; messages: ChatMessage[] }
  | { t: 'left' }
  | { t: 'error'; message: string };
