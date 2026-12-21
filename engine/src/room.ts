/**
 * Logica di una stanza multiplayer, indipendente da dove gira (server Node sul
 * PC o Durable Object su Cloudflare).
 *
 * - Lo stato (RoomData) è un oggetto JSON semplice: si può salvare e ricaricare.
 * - I giocatori sono identificati dal loro token segreto, non dalla posizione.
 * - L'ambiente che ospita la stanza fornisce un RoomHost: invio dei messaggi,
 *   stato delle connessioni, timer, salvataggio del registro e dell'Elo.
 * - Nelle partite classificate c'è un tempo limite per mossa, e chi esce (o
 *   resta inattivo) è eliminato in quel momento: il posto passa a un bot.
 */

import type { EloChange, PublicAccount } from './accounts';
import { botFromSpec } from './bots';
import { observe } from './observation';
import type { ClientMessage, RoomSettings, ServerMessage } from './protocol';
import { GameRecord, newRecord, roundRecord } from './records';
import { GameState, Move, applyMove, legalMoves, moveKey, newGame, nextRound } from './rules';
import type { Rng } from './rng';

export const BOT_SPECS = { facile: 'heuristic2', medio: 'ismcts:300', difficile: 'ismcts:2000' } as const;

export const ROOM_TIMING = {
  botDelayMs: 700,
  trickPauseMs: 1500,
  /** Partite classificate: tempo per una mossa e pausa massima tra i round. */
  turnMs: 60_000,
  nextRoundMs: 15_000,
};

export const RANKED_MIN_PLAYERS = 3;
/** Mosse scadute di fila dopo le quali si è considerati usciti. */
const MAX_TIMEOUTS = 3;

/** Una stanza inattiva da più di così si può riutilizzare. */
export const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

export interface RoomSeat {
  name: string;
  /** Segreto del giocatore; vuoto per i bot. */
  token: string;
  bot: boolean;
  /** Partite classificate: resta anche se il posto passa a un bot. */
  account?: { username: string; elo: number };
  /** Mosse scadute di fila. */
  timeouts?: number;
}

export interface RoomData {
  code: string;
  settings: RoomSettings;
  seats: RoomSeat[];
  /** Token dell'host (chi ha creato la stanza). */
  hostToken: string;
  state: GameState | null;
  record: GameRecord | null;
  initialHands: number[][];
  lastActivity: number;
  /** Partite classificate: scadenza della mossa o del prossimo round. */
  deadline?: number | null;
  /** Posti usciti di classifica, in ordine; chi esce insieme sta nello stesso gruppo. */
  outs?: number[][];
  /** Classifica finale (nomi utente, dal primo), appena è decisa. */
  ranking?: string[][] | null;
  elo?: EloChange[] | null;
}

export interface RoomHost {
  send(token: string, msg: ServerMessage): void;
  isConnected(token: string): boolean;
  /** Chiedi di chiamare onTimer() tra `delayMs` (sostituisce richieste precedenti). */
  schedule(delayMs: number): void;
  saveRecord(record: GameRecord): void;
  /** Registra la classifica e poi chiama `done`. Può essere ripetuta per la stessa partita. */
  rateGame(gameId: string, ranking: string[][], done: (changes: EloChange[]) => void): void;
}

/** Generatore casuale crittografico (disponibile in Node, browser e Workers). */
export const cryptoRng: Rng = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 4294967296;
};

export function randomToken(): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function randomRoomCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: 4 }, () => letters[Math.floor(cryptoRng() * letters.length)]).join('');
}

export function validSettings(s: Partial<RoomSettings> | undefined): RoomSettings {
  return {
    numPlayers: Math.min(6, Math.max(3, Math.floor(Number(s?.numPlayers) || 4))),
    hints: !!s?.hints && !s?.ranked,
    botLevel: s?.botLevel && s.botLevel in BOT_SPECS ? s.botLevel : 'medio',
    ranked: !!s?.ranked,
  };
}

export function newRoomData(code: string, settings: RoomSettings): RoomData {
  return {
    code,
    settings,
    seats: [],
    hostToken: '',
    state: null,
    record: null,
    initialHands: [],
    lastActivity: Date.now(),
  };
}

/** La stanza può essere riusata per una nuova partita (vuota, finita o scaduta). */
export function roomReusable(data: RoomData | null | undefined): boolean {
  if (!data) return true;
  if (Date.now() - data.lastActivity > ROOM_TTL_MS) return true;
  return data.state?.phase === 'gameOver';
}

export class RoomCore {
  constructor(
    public data: RoomData,
    private host: RoomHost,
  ) {}

  get started(): boolean {
    return this.data.state !== null;
  }

  get ranked(): boolean {
    return !!this.data.settings.ranked;
  }

  seatOf(token: string): number {
    return token ? this.data.seats.findIndex((s) => s.token === token && !s.bot) : -1;
  }

  /** Aggiunge un giocatore in sala d'attesa; restituisce il suo token. */
  addPlayer(name: string, account: PublicAccount | null = null): string {
    const d = this.data;
    if (this.ranked) {
      if (!account) throw new Error('Per le partite classificate devi accedere al tuo account');
      if (d.seats.some((s) => s.account?.username === account.username)) {
        throw new Error('Questo account è già nella stanza');
      }
    }
    if (this.started) throw new Error('La partita è già iniziata');
    if (d.seats.length >= d.settings.numPlayers) throw new Error('La stanza è piena');
    const token = randomToken();
    if (this.ranked && account) {
      const { username, elo } = account;
      d.seats.push({ name: username, token, bot: false, account: { username, elo } });
    } else {
      d.seats.push({ name: name.trim().slice(0, 16) || `Giocatore ${d.seats.length + 1}`, token, bot: false });
    }
    if (!d.hostToken) d.hostToken = token;
    this.touch();
    return token;
  }

  /** Una connessione si è chiusa. In sala d'attesa il posto si libera. */
  disconnected(token: string): void {
    if (!this.started) {
      this.removeLobbySeat(token);
    }
    this.broadcast();
  }

  /** Uscita volontaria: a partita iniziata il posto passa a un bot. */
  leave(token: string): void {
    const d = this.data;
    const i = this.seatOf(token);
    if (i < 0) return;
    if (!this.started) {
      this.removeLobbySeat(token);
    } else {
      if (this.ranked) this.markOut([i]);
      const seat = d.seats[i];
      seat.bot = true;
      seat.token = '';
      seat.name = `${seat.name} (bot)`;
      if (d.hostToken === token) {
        d.hostToken = d.seats.find((s) => !s.bot && this.host.isConnected(s.token))?.token ?? '';
      }
      this.touch();
      this.scheduleNext();
    }
    this.broadcast();
  }

  private removeLobbySeat(token: string): void {
    const d = this.data;
    d.seats = d.seats.filter((s) => s.token !== token);
    if (d.hostToken === token) d.hostToken = d.seats[0]?.token ?? '';
  }

  start(token: string): void {
    const d = this.data;
    if (token !== d.hostToken) throw new Error('Solo chi ha creato la stanza può iniziare');
    if (this.started) return;
    if (this.ranked && d.seats.length < RANKED_MIN_PLAYERS) {
      throw new Error(`Servono almeno ${RANKED_MIN_PLAYERS} giocatori`);
    }
    // Nelle classificate niente bot: si gioca con chi c'è.
    const n = this.ranked ? d.seats.length : d.settings.numPlayers;
    let b = 1;
    while (d.seats.length < n) d.seats.push({ name: `Bot ${b++}`, token: '', bot: true });
    d.state = newGame(n, cryptoRng, { dealer: Math.floor(cryptoRng() * n) });
    d.initialHands = d.state.hands.map((h) => h.slice());
    d.record = newRecord(
      'multiplayer',
      d.seats.map((s) =>
        s.bot
          ? { name: s.name, kind: 'bot', botLevel: d.settings.botLevel }
          : { name: s.name, kind: 'human', ...(s.account && { account: s.account.username }) },
      ),
    );
    d.record.tags.push(`stanza:${d.code}`);
    if (this.ranked) d.record.tags.push('classificata');
    this.touch();
    this.scheduleNext();
    this.broadcast();
  }

  move(token: string, move: Move): void {
    const s = this.data.state;
    if (!s) throw new Error('La partita non è iniziata');
    if (s.toMove !== this.seatOf(token)) throw new Error('Non è il tuo turno');
    if (!legalMoves(s).some((m) => moveKey(m) === moveKey(move))) throw new Error('Mossa non valida');
    this.data.seats[s.toMove].timeouts = 0;
    this.apply(move);
  }

  nextRound(token: string): void {
    const d = this.data;
    const s = d.state;
    if (!s || s.phase !== 'roundOver') return;
    if (token !== d.hostToken) throw new Error('Solo chi ha creato la stanza può avviare il round');
    this.advanceRound();
  }

  private advanceRound(): void {
    const d = this.data;
    const s = d.state!;
    nextRound(s, cryptoRng);
    d.initialHands = s.hands.map((h) => h.slice());
    this.touch();
    this.scheduleNext();
    this.broadcast();
  }

  /** Da chiamare quando scatta il timer richiesto con schedule. */
  onTimer(): void {
    const d = this.data;
    const s = d.state;
    if (!s || s.phase === 'gameOver') return;
    const seat = s.phase === 'roundOver' ? null : d.seats[s.toMove];
    if (!seat?.bot) {
      // Scadenza di un umano o della pausa tra i round (solo classificate).
      if (!d.deadline) return;
      const left = d.deadline - Date.now();
      if (left > 0) {
        this.host.schedule(left);
        return;
      }
      if (!seat) {
        this.advanceRound();
        return;
      }
      seat.timeouts = (seat.timeouts ?? 0) + 1;
      if (seat.timeouts >= MAX_TIMEOUTS) {
        const token = seat.token;
        this.host.send(token, { t: 'left' });
        this.host.send(token, { t: 'error', message: 'Sei uscito dalla partita per inattività' });
        this.leave(token); // il bot giocherà questa mossa
        return;
      }
    }
    const bot = botFromSpec(BOT_SPECS[this.data.settings.botLevel]);
    this.apply(bot.choose(observe(s, s.toMove), cryptoRng));
  }

  private apply(move: Move): void {
    const d = this.data;
    const s = d.state!;
    applyMove(s, move);
    const trickDone = move.type === 'play' && s.trick.length === 0;
    if (s.phase === 'roundOver' || s.phase === 'gameOver') {
      const rec = d.record!;
      rec.rounds.push(roundRecord(s, d.initialHands));
      if (s.phase === 'gameOver') {
        rec.winner = s.winner;
        rec.endedAt = new Date().toISOString();
      }
      this.host.saveRecord(rec);
      if (this.ranked) this.markOut(s.alive.flatMap((alive, p) => (alive ? [] : [p])));
    }
    this.touch();
    this.scheduleNext(trickDone ? ROOM_TIMING.trickPauseMs : 0);
    this.broadcast();
  }

  /**
   * Segna i posti usciti di classifica (eliminati insieme o usciti dalla
   * partita). Quando ne resta al massimo uno la classifica è decisa.
   */
  private markOut(seats: number[]): void {
    const d = this.data;
    if (d.ranking) return;
    const outs = (d.outs ??= []);
    const group = seats.filter((p) => !outs.flat().includes(p));
    if (group.length > 0) outs.push(group);
    const left = d.seats.flatMap((_, p) => (outs.flat().includes(p) ? [] : [p]));
    if (left.length > 1) return;
    if (left.length === 1) outs.push(left);
    d.ranking = outs
      .slice()
      .reverse()
      .map((g) => g.map((p) => d.seats[p].account!.username));
    this.rateIfNeeded();
  }

  /** Chiede di registrare l'Elo; se una volta fallisce, si riprova al messaggio successivo. */
  rateIfNeeded(): void {
    const d = this.data;
    if (!d.ranking || d.elo || !d.record) return;
    this.host.rateGame(d.record.id, d.ranking, (changes) => {
      if (d.elo) return;
      d.elo = changes;
      d.record!.elo = changes;
      this.host.saveRecord(d.record!);
      this.broadcast();
    });
  }

  /** Programma la prossima azione automatica: mossa del bot o scadenza. */
  private scheduleNext(extraDelay = 0): void {
    const d = this.data;
    const s = d.state;
    d.deadline = null;
    if (!s || s.phase === 'gameOver') return;
    if (s.phase !== 'roundOver' && d.seats[s.toMove].bot) {
      this.host.schedule(ROOM_TIMING.botDelayMs + extraDelay);
      return;
    }
    if (!this.ranked) return;
    const delay = extraDelay + (s.phase === 'roundOver' ? ROOM_TIMING.nextRoundMs : ROOM_TIMING.turnMs);
    d.deadline = Date.now() + delay;
    this.host.schedule(delay);
  }

  private touch(): void {
    this.data.lastActivity = Date.now();
  }

  /** Invia a ciascun giocatore la sua vista aggiornata. */
  broadcast(): void {
    const d = this.data;
    const hostIndex = d.seats.findIndex((s) => s.token === d.hostToken && !s.bot);
    d.seats.forEach((seat, i) => {
      if (seat.bot) return;
      if (!d.state) {
        this.host.send(seat.token, {
          t: 'lobby',
          code: d.code,
          settings: d.settings,
          players: d.seats.map((p) => ({
            name: p.name,
            connected: this.host.isConnected(p.token),
            isHost: p.token === d.hostToken,
            ...(p.account && { elo: p.account.elo }),
          })),
          you: i,
        });
      } else {
        this.host.send(seat.token, {
          t: 'game',
          code: d.code,
          settings: d.settings,
          obs: observe(d.state, i),
          names: d.seats.map((p) => p.name),
          bots: d.seats.map((p) => p.bot),
          connected: d.seats.map((p) => p.bot || this.host.isConnected(p.token)),
          host: hostIndex,
          msLeft: d.deadline ? Math.max(0, d.deadline - Date.now()) : null,
          elo: d.elo ?? null,
        });
      }
    });
  }
}

/** Una connessione di un client a una stanza. */
export interface RoomConnection {
  /** Token del giocatore, una volta entrato. */
  token: string | null;
  /** Account verificato di chi crea o entra, se ha mandato una sessione valida. */
  account?: PublicAccount | null;
  send(msg: ServerMessage): void;
}

/**
 * Applica un messaggio di un client. `core` è null se la stanza non esiste
 * ancora; `createCore` la crea. Restituisce la stanza (eventualmente nuova).
 * Gli errori vengono lanciati come eccezioni con un messaggio leggibile.
 */
export function handleRoomMessage(
  core: RoomCore | null,
  createCore: (settings: RoomSettings) => RoomCore,
  conn: RoomConnection,
  msg: ClientMessage,
): RoomCore | null {
  const joined = (room: RoomCore, token: string) => {
    conn.token = token;
    conn.send({ t: 'joined', code: room.data.code, seat: room.seatOf(token), token });
    room.broadcast();
  };
  const need = (): [RoomCore, string] => {
    if (!core || !conn.token) throw new Error('Non sei in una stanza');
    return [core, conn.token];
  };

  core?.rateIfNeeded();

  switch (msg.t) {
    case 'create': {
      if (core && !roomReusable(core.data)) throw new Error('Codice già in uso, riprova');
      const room = createCore(validSettings(msg.settings));
      joined(room, room.addPlayer(String(msg.name ?? ''), conn.account));
      return room;
    }
    case 'join': {
      if (!core) throw new Error('Stanza non trovata');
      joined(core, core.addPlayer(String(msg.name ?? ''), conn.account));
      return core;
    }
    case 'rejoin': {
      if (!core || core.seatOf(msg.token) < 0) throw new Error('Impossibile rientrare nella stanza');
      joined(core, msg.token);
      return core;
    }
    case 'start': {
      const [room, token] = need();
      room.start(token);
      return room;
    }
    case 'move': {
      const [room, token] = need();
      room.move(token, msg.move);
      return room;
    }
    case 'nextRound': {
      const [room, token] = need();
      room.nextRound(token);
      return room;
    }
    case 'leave': {
      if (core && conn.token) core.leave(conn.token);
      conn.token = null;
      conn.send({ t: 'left' });
      return core;
    }
    default:
      throw new Error('Messaggio sconosciuto');
  }
}
