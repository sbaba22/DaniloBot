/**
 * Logica di una stanza multiplayer, indipendente da dove gira (server Node sul
 * PC o Durable Object su Cloudflare).
 *
 * - Lo stato (RoomData) è un oggetto JSON semplice: si può salvare e ricaricare.
 * - I giocatori sono identificati dal loro token segreto, non dalla posizione.
 * - L'ambiente che ospita la stanza fornisce un RoomHost: invio dei messaggi,
 *   stato delle connessioni, timer, salvataggio del registro e dell'Elo.
 * - Nelle partite classificate c'è un tempo limite per mossa. Se qualcuno esce
 *   o non muove in tempo, un bot gioca al suo posto finché non rientra.
 */

import type { EloChange, PublicAccount } from './accounts';
import { botFromSpec } from './bots';
import { validBack } from './cosmetics';
import { observe, revealHands } from './observation';
import { CHAT_MAX_LENGTH, type ClientMessage, type Peek, type RoomSettings, type ServerMessage } from './protocol';
import type { ChampRoomGame } from './championships';
import type { RoomOpened } from './push';
import { GameRecord, accountPlacings, newRecord, roundRecord } from './records';
import { GameState, Move, applyMove, legalMoves, moveKey, newGame, nextRound } from './rules';
import type { Rng } from './rng';

export const BOT_SPECS = { facile: 'heuristic2', medio: 'ismcts:300', difficile: 'ismcts:2000' } as const;

export const ROOM_TIMING = {
  botDelayMs: 700,
  trickPauseMs: 1500,
  /** Partite classificate: tempo per una mossa e pausa massima tra i round. */
  turnMs: 180_000,
  nextRoundMs: 60_000,
};

/** Chat: messaggi conservati e pausa minima tra due dello stesso giocatore. */
export const CHAT_KEEP = 30;
export const CHAT_PAUSE_MS = 500;

/** Limiti del gioco: in una stanza si entra finché c'è posto al tavolo più grande. */
export const TABLE_MIN = 3;
export const TABLE_MAX = 6;

const tableSize = (n: unknown) => Math.min(TABLE_MAX, Math.max(TABLE_MIN, Math.floor(Number(n) || 4)));

export const RANKED_MIN_PLAYERS = 3;
/** Nei campionati una partita conta solo con almeno due account. */
export const CHAMPIONSHIP_MIN_PLAYERS = 2;

/** Quante persone servono per iniziare (gli altri posti possono essere bot). */
export function minPlayers(s: RoomSettings): number {
  return s.ranked ? RANKED_MIN_PLAYERS : s.championship ? CHAMPIONSHIP_MIN_PLAYERS : 1;
}

/** Una stanza inattiva da più di così si può riutilizzare. */
export const ROOM_TTL_MS = 6 * 60 * 60 * 1000;

export interface RoomSeat {
  name: string;
  /** Segreto del giocatore; vuoto per i bot. */
  token: string;
  bot: boolean;
  /** Solo nelle partite classificate. */
  account?: { username: string; elo: number };
  /** Partite classificate: assente, un bot gioca al suo posto finché non rientra. */
  away?: boolean;
  /** Sala d'attesa dopo una partita: non ha ancora scelto se giocare di nuovo. */
  waiting?: boolean;
  /** Dorso delle sue carte. */
  back?: string;
}

export interface RoomData {
  code: string;
  settings: RoomSettings;
  seats: RoomSeat[];
  /** Token dell'host: chi ha creato la stanza, o chi ne ha preso il posto. */
  hostToken: string;
  state: GameState | null;
  record: GameRecord | null;
  initialHands: number[][];
  /** Posti di persone per cui un bot ha giocato in questo round. */
  substituted?: number[];
  lastActivity: number;
  /** Partite classificate: scadenza della mossa o del prossimo round. */
  deadline?: number | null;
  /** Posti eliminati, in ordine; chi esce insieme sta nello stesso gruppo. */
  outs?: number[][];
  /** Classifica finale (nomi utente, dal primo), appena è decisa. */
  ranking?: string[][] | null;
  elo?: EloChange[] | null;
  /** Account di chi ha creato la stanza: la partita di campionato risulta inserita da lui. */
  creator?: string;
  /** La partita finita è già nel campionato. */
  champSaved?: boolean;
  /** Ultimi messaggi della chat; restano anche tra una partita e l'altra. */
  chat?: { id: number; token: string; name: string; text: string; at: number }[];
  /** Eliminati che vedono, o hanno chiesto di vedere, le carte di chi gioca. Vale per tutta la partita. */
  peeks?: Peek[];
}

export interface RoomHost {
  send(token: string, msg: ServerMessage): void;
  isConnected(token: string): boolean;
  /** Chiedi di chiamare onTimer() tra `delayMs` (sostituisce richieste precedenti). */
  schedule(delayMs: number): void;
  saveRecord(record: GameRecord): void;
  /** Registra la classifica e poi chiama `done`. Può essere ripetuta per la stessa partita. */
  rateGame(gameId: string, ranking: string[][], done: (changes: EloChange[]) => void): void;
  /** Aggiunge la partita al campionato e poi chiama `done`. Può essere ripetuta per la stessa partita. */
  saveToChampionship(game: ChampRoomGame, done: () => void): void;
  /** Avvisa gli altri partecipanti del campionato che la stanza è aperta. */
  announceRoom(room: RoomOpened): void;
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
  const code = String(s?.championship?.code ?? '').toUpperCase();
  return {
    numPlayers: tableSize(s?.numPlayers),
    hints: !!s?.hints && !s?.ranked,
    botLevel: s?.botLevel && s.botLevel in BOT_SPECS ? s.botLevel : 'medio',
    ranked: !!s?.ranked,
    ...(/^[A-Z0-9]{6}$/.test(code) && {
      championship: { code, name: String(s?.championship?.name ?? '').slice(0, 40) || code },
    }),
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
    } else if (d.settings.championship) {
      if (!account) throw new Error('Per le partite di campionato devi accedere al tuo account');
      if (d.seats.some((s) => s.account?.username === account.username)) {
        throw new Error('Questo account è già nella stanza');
      }
    }
    if (this.started) throw new Error('La partita è già iniziata');
    if (d.seats.length >= TABLE_MAX) throw new Error('La stanza è piena');
    const token = randomToken();
    if (this.ranked && account) {
      const { username, elo } = account;
      d.seats.push({ name: username, token, bot: false, account: { username, elo } });
    } else {
      // Anche nelle partite normali chi ha fatto l'accesso viene legato al suo account,
      // così la partita compare nel suo storico (il nome mostrato resta quello scelto).
      d.seats.push({
        name: name.trim().slice(0, 16) || `Giocatore ${d.seats.length + 1}`,
        token,
        bot: false,
        ...(account && { account: { username: account.username, elo: account.elo } }),
      });
    }
    if (!d.hostToken) d.hostToken = token;
    d.creator ??= account?.username;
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

  /**
   * Uscita volontaria: a partita iniziata il posto passa a un bot (nelle
   * classificate solo finché il giocatore non rientra).
   */
  leave(token: string): void {
    const d = this.data;
    const i = this.seatOf(token);
    if (i < 0) return;
    if (!this.started) {
      this.removeLobbySeat(token);
    } else if (this.ranked) {
      this.setAway(d.seats[i]);
      if (d.state!.toMove === i) this.scheduleNext();
    } else {
      const seat = d.seats[i];
      seat.bot = true;
      seat.token = '';
      seat.back = undefined;
      seat.name = `${seat.name} (bot)`;
      // Le sue richieste non servono più; a quelle ricevute ora risponde il bot, che accetta sempre.
      d.peeks = d.peeks?.filter((k) => k.from !== i).map((k) => (k.to === i ? { ...k, ok: true } : k));
      this.touch();
      this.scheduleNext();
    }
    this.broadcast();
  }

  /**
   * A partita iniziata, se l'host non è presente il ruolo passa a chi lo è.
   * Se in quel momento non c'è nessuno, lo prende il primo che si ricollega
   * (altrimenti nessuno potrebbe più avviare il round).
   */
  private ensureHost(): void {
    const d = this.data;
    if (!this.started) return;
    const present = d.seats.filter((s) => !s.bot && !s.away && this.host.isConnected(s.token));
    if (present.length > 0 && !present.some((s) => s.token === d.hostToken)) d.hostToken = present[0].token;
  }

  private setAway(seat: RoomSeat): void {
    seat.away = true;
  }

  /** Il giocatore è tornato: riprende il posto dal bot. */
  resume(token: string): void {
    const d = this.data;
    const i = this.seatOf(token);
    if (i < 0) return;
    if (d.seats[i].waiting) this.confirmSeat(i);
    if (!d.seats[i].away) return;
    d.seats[i].away = false;
    this.touch();
    if (d.state?.toMove === i) this.scheduleNext();
  }

  setBack(token: string, back: unknown): void {
    const seat = this.data.seats[this.seatOf(token)];
    if (seat) seat.back = validBack(back) ?? seat.back;
  }

  /** Token del posto di questo account in una classificata già iniziata. */
  tokenForAccount(account: PublicAccount | null | undefined): string | null {
    if (!account || !this.ranked || !this.started) return null;
    return this.data.seats.find((s) => s.account?.username === account.username)?.token ?? null;
  }

  private botPlays(p: number): boolean {
    const seat = this.data.seats[p];
    return seat.bot || !!seat.away;
  }

  private removeLobbySeat(token: string): void {
    const d = this.data;
    d.seats = d.seats.filter((s) => s.token !== token);
    if (d.hostToken === token) d.hostToken = d.seats.find((s) => !s.waiting)?.token ?? '';
  }

  /** Chi non aveva ancora risposto gioca di nuovo; se manca l'host, lo diventa. */
  private confirmSeat(i: number): void {
    const d = this.data;
    d.seats[i].waiting = false;
    if (!d.hostToken) d.hostToken = d.seats[i].token;
    this.touch();
  }

  /**
   * "Gioca ancora": il primo che lo chiede riporta la stanza in sala d'attesa,
   * con lo stesso codice e le stesse impostazioni, e diventa host. Gli altri
   * presenti tengono il posto ma devono confermare; bot e assenti lo lasciano.
   */
  playAgain(token: string): void {
    const d = this.data;
    const i = this.seatOf(token);
    if (i < 0) throw new Error('Non sei più in questa stanza');
    if (!d.state) {
      if (d.seats[i].waiting) this.confirmSeat(i);
    } else {
      if (d.state.phase !== 'gameOver') throw new Error('La partita non è finita');
      // Ripartendo si perde la classifica di questa partita: prima va registrata.
      if (this.ranked && !d.elo) throw new Error("Sto ancora registrando l'Elo, riprova tra un attimo");
      const elo = new Map(d.elo?.map((c) => [c.username, c.after]));
      d.seats = d.seats
        .filter((s) => s.token === token || (!s.bot && !s.away && this.host.isConnected(s.token)))
        .map((s) => ({
          name: s.name,
          token: s.token,
          bot: false,
          ...(s.account && {
            account: { username: s.account.username, elo: elo.get(s.account.username) ?? s.account.elo },
          }),
          waiting: s.token !== token,
          ...(s.back && { back: s.back }),
        }));
      d.hostToken = token;
      d.state = null;
      d.record = null;
      d.initialHands = [];
      d.deadline = null;
      d.outs = [];
      d.ranking = null;
      d.elo = null;
      d.champSaved = false;
      d.peeks = [];
      this.touch();
    }
    this.broadcast();
  }

  /** Quanti si gioca (i bot riempiono i posti vuoti): lo cambia l'host in sala d'attesa. */
  setPlayers(token: string, numPlayers: unknown): void {
    const d = this.data;
    if (this.started) throw new Error('La partita è già iniziata');
    if (token !== d.hostToken) throw new Error("Solo l'host può cambiare il numero di giocatori");
    d.settings.numPlayers = tableSize(numPlayers);
    this.touch();
    this.broadcast();
  }

  start(token: string): void {
    const d = this.data;
    if (token !== d.hostToken) throw new Error('Solo chi ha creato la stanza può iniziare');
    if (this.started) return;
    const ready = d.seats.filter((s) => !s.waiting);
    const min = minPlayers(d.settings);
    if (ready.length < min) throw new Error(`Servono almeno ${min} giocatori`);
    // Chi non ha confermato la nuova partita resta fuori.
    for (const s of d.seats) {
      if (s.waiting) this.host.send(s.token, { t: 'error', message: 'Hanno iniziato una nuova partita senza di te' });
    }
    d.seats = ready;
    // Nelle classificate niente bot: si gioca con chi c'è.
    const n = this.ranked ? d.seats.length : Math.max(d.seats.length, d.settings.numPlayers);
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
    if (d.settings.championship) d.record.tags.push(`campionato:${d.settings.championship.code}`);
    this.touch();
    this.scheduleNext();
    this.broadcast();
  }

  move(token: string, move: Move): void {
    const s = this.data.state;
    if (!s) throw new Error('La partita non è iniziata');
    if (s.toMove !== this.seatOf(token)) throw new Error('Non è il tuo turno');
    if (!legalMoves(s).some((m) => moveKey(m) === moveKey(move))) throw new Error('Mossa non valida');
    this.data.seats[s.toMove].away = false;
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
    if (!seat || !this.botPlays(s.toMove)) {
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
      this.setAway(seat);
    }
    const played = (d.substituted ??= []);
    if (d.seats[s.toMove].away && !played.includes(s.toMove)) played.push(s.toMove);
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
      rec.rounds.push({
        ...roundRecord(s, d.initialHands),
        ...(d.substituted?.length && { substituted: d.substituted }),
      });
      d.substituted = [];
      if (s.phase === 'gameOver') {
        rec.winner = s.winner;
        rec.endedAt = new Date().toISOString();
      }
      this.host.saveRecord(rec);
      if (this.ranked) this.markOut(s.alive.flatMap((alive, p) => (alive ? [] : [p])));
      this.saveToChampionshipIfNeeded();
    }
    this.touch();
    this.scheduleNext(trickDone ? ROOM_TIMING.trickPauseMs : 0);
    this.broadcast();
  }

  /**
   * Segna i posti eliminati in questo round. Quando ne resta al massimo uno la classifica è decisa.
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
    const rec = d.record;
    if (!d.ranking || d.elo || !rec) return;
    this.host.rateGame(rec.id, d.ranking, (changes) => {
      // Risposta doppia, o arrivata quando la stanza è già a un'altra partita.
      if (d.elo || d.record !== rec) return;
      d.elo = changes;
      rec.elo = changes;
      this.host.saveRecord(rec);
      this.broadcast();
    });
  }

  /** Aggiunge la partita finita al suo campionato; se fallisce, si riprova al messaggio successivo. */
  saveToChampionshipIfNeeded(): void {
    const d = this.data;
    const rec = d.record;
    const champ = d.settings.championship;
    if (!champ || !d.creator || !rec || d.champSaved || d.state?.phase !== 'gameOver') return;
    const placings = accountPlacings(rec);
    if (!placings) return;
    const game = { code: champ.code, by: d.creator, recordId: rec.id, startedAt: rec.startedAt, placings };
    this.host.saveToChampionship(game, () => {
      if (d.champSaved || d.record !== rec) return;
      d.champSaved = true;
      this.broadcast();
    });
  }

  /** Programma la prossima azione automatica: mossa del bot o scadenza. */
  private scheduleNext(extraDelay = 0): void {
    const d = this.data;
    const s = d.state;
    d.deadline = null;
    if (!s || s.phase === 'gameOver') return;
    if (s.phase !== 'roundOver' && this.botPlays(s.toMove)) {
      this.host.schedule(ROOM_TIMING.botDelayMs + extraDelay);
      return;
    }
    if (!this.ranked) return;
    const delay = extraDelay + (s.phase === 'roundOver' ? ROOM_TIMING.nextRoundMs : ROOM_TIMING.turnMs);
    d.deadline = Date.now() + delay;
    this.host.schedule(delay);
  }

  /** Un eliminato chiede di vedere le carte di chi gioca ancora. I bot accettano sempre. */
  askHand(token: string, to: unknown): void {
    const d = this.data;
    const from = this.seatOf(token);
    if (!d.state || from < 0) throw new Error('Non stai giocando');
    if (d.state.alive[from]) throw new Error('Puoi vedere le carte degli altri solo da eliminato');
    if (typeof to !== 'number' || !d.state.alive[to]) throw new Error('Quel giocatore non è più in gioco');
    const peeks = (d.peeks ??= []);
    if (peeks.some((k) => k.from === from && k.to === to)) return;
    peeks.push({ from, to, ok: d.seats[to].bot });
    this.touch();
    this.broadcast();
  }

  /** Risposta a una richiesta; con `ok` false si smette anche di mostrarle. */
  answerHand(token: string, from: unknown, ok: unknown): void {
    const d = this.data;
    const to = this.seatOf(token);
    const peek = d.peeks?.find((k) => k.from === from && k.to === to);
    if (to < 0 || !peek) return;
    if (ok === true) peek.ok = true;
    else {
      d.peeks = d.peeks!.filter((k) => k !== peek);
      const text = peek.ok ? 'non ti mostra più le carte' : 'preferisce non mostrarti le carte';
      this.host.send(d.seats[peek.from].token, { t: 'error', message: `${d.seats[to].name} ${text}` });
    }
    this.touch();
    this.broadcast();
  }

  /** Messaggio di chat di un giocatore, inoltrato a tutta la stanza. */
  say(token: string, textIn: unknown): void {
    const d = this.data;
    const i = this.seatOf(token);
    if (i < 0) throw new Error('Non sei più in questa stanza');
    const text = typeof textIn === 'string' ? textIn.trim().replace(/\s+/g, ' ').slice(0, CHAT_MAX_LENGTH) : '';
    if (!text) return;
    const chat = (d.chat ??= []);
    const now = Date.now();
    if (chat.some((m) => m.token === token && now - m.at < CHAT_PAUSE_MS)) throw new Error('Un messaggio alla volta!');
    chat.push({ id: (chat.at(-1)?.id ?? 0) + 1, token, name: d.seats[i].name, text, at: now });
    d.chat = chat.slice(-CHAT_KEEP);
    this.touch();
    for (const seat of d.seats) if (!seat.bot) this.host.send(seat.token, this.chatFor(seat.token));
  }

  /** Stanza appena creata da un campionato: parte la notifica agli altri. */
  announce(): void {
    const { settings, creator, code } = this.data;
    if (settings.championship && creator) {
      this.host.announceRoom({ championship: settings.championship.code, room: code, by: creator });
    }
  }

  /** La chat vista da un giocatore (i token degli altri restano segreti). */
  chatFor(token: string): ServerMessage {
    const messages = (this.data.chat ?? []).map((m) => {
      const seat = this.seatOf(m.token);
      return { id: m.id, name: m.name, text: m.text, mine: m.token === token, ...(seat >= 0 && { seat }) };
    });
    return { t: 'chat', messages };
  }

  private touch(): void {
    this.data.lastActivity = Date.now();
  }

  /** Invia a ciascun giocatore la sua vista aggiornata. */
  broadcast(): void {
    this.ensureHost();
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
            ...(this.ranked && p.account && { elo: p.account.elo }),
            ...(p.waiting && { waiting: true }),
          })),
          you: i,
        });
      } else {
        const { alive } = d.state;
        const peeks = (d.peeks ?? []).filter((k) => (k.from === i || k.to === i) && !alive[k.from] && alive[k.to]);
        const shown = peeks.filter((k) => k.from === i && k.ok).map((k) => k.to);
        this.host.send(seat.token, {
          t: 'game',
          code: d.code,
          settings: d.settings,
          obs: revealHands(observe(d.state, i), d.state, shown),
          names: d.seats.map((p) => (p.away ? `${p.name} (bot)` : p.name)),
          bots: d.seats.map((_, p) => this.botPlays(p)),
          connected: d.seats.map((p, j) => this.botPlays(j) || this.host.isConnected(p.token)),
          backs: d.seats.map((p) => p.back ?? null),
          host: hostIndex,
          msLeft: d.deadline ? Math.max(0, d.deadline - Date.now()) : null,
          elo: d.elo ?? null,
          champSaved: !!d.champSaved,
          peeks,
          ...(d.state.phase === 'gameOver' && d.record && { record: d.record }),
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
  const joined = (room: RoomCore, token: string, back: unknown) => {
    room.setBack(token, back);
    conn.token = token;
    conn.send({ t: 'joined', code: room.data.code, seat: room.seatOf(token), token });
    room.broadcast();
    conn.send(room.chatFor(token));
  };
  const need = (): [RoomCore, string] => {
    if (!core || !conn.token) throw new Error('Non sei in una stanza');
    return [core, conn.token];
  };

  core?.rateIfNeeded();
  core?.saveToChampionshipIfNeeded();

  switch (msg.t) {
    case 'create': {
      if (core && !roomReusable(core.data)) throw new Error('Codice già in uso, riprova');
      const room = createCore(validSettings(msg.settings));
      joined(room, room.addPlayer(String(msg.name ?? ''), conn.account), msg.back);
      room.announce();
      return room;
    }
    case 'join': {
      if (!core) throw new Error('Stanza non trovata');
      const back = core.tokenForAccount(conn.account);
      if (back) core.resume(back);
      joined(core, back ?? core.addPlayer(String(msg.name ?? ''), conn.account), msg.back);
      return core;
    }
    case 'rejoin': {
      if (!core || core.seatOf(msg.token) < 0) throw new Error('Impossibile rientrare nella stanza');
      core.resume(msg.token);
      joined(core, msg.token, msg.back);
      return core;
    }
    case 'start': {
      const [room, token] = need();
      room.start(token);
      return room;
    }
    case 'players': {
      const [room, token] = need();
      room.setPlayers(token, msg.numPlayers);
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
    case 'again': {
      const [room, token] = need();
      room.playAgain(token);
      return room;
    }
    case 'chat': {
      const [room, token] = need();
      room.say(token, msg.text);
      return room;
    }
    case 'askHand': {
      const [room, token] = need();
      room.askHand(token, msg.seat);
      return room;
    }
    case 'answerHand': {
      const [room, token] = need();
      room.answerHand(token, msg.seat, msg.ok);
      return room;
    }
    case 'leave': {
      const token = conn.token;
      conn.token = null; // prima, così chi esce non risulta più connesso
      if (core && token) core.leave(token);
      conn.send({ t: 'left' });
      return core;
    }
    default:
      throw new Error('Messaggio sconosciuto');
  }
}
