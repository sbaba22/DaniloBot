/**
 * DaniloBot online su Cloudflare.
 *
 * - L'app (app/dist) è servita come file statici.
 * - Ogni stanza è un Durable Object identificato dal suo codice: tiene lo
 *   stato della partita, lo salva a ogni mossa (così sopravvive se Cloudflare
 *   la "addormenta") e fa giocare i bot tramite allarmi programmati.
 * - Il registro delle partite sta in un unico Durable Object "Records",
 *   gli account e l'Elo in "Accounts".
 *
 * La logica di gioco è la stessa del server per PC (engine/src/room.ts).
 */

import { DurableObject } from 'cloudflare:workers';
import {
  ACCOUNT_PATHS,
  AccountService,
  AccountStore,
  ChampRoomGame,
  ChampionshipService,
  handleChampionshipRequest,
  isChampionshipsPath,
  ClientMessage,
  PUSH_PATH,
  PushService,
  RoomOpened,
  handlePushRequest,
  EloChange,
  GameRecord,
  PublicAccount,
  RoomConnection,
  bearerToken,
  recordsOfAccount,
  RoomCore,
  RoomData,
  RoomHost,
  ROOM_TIMING,
  handleAccountRequest,
  handleRoomMessage,
  newRoomData,
  randomRoomCode,
} from '@danilobot/engine';

interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<Room>;
  RECORDS: DurableObjectNamespace<Records>;
  ACCOUNTS: DurableObjectNamespace<Accounts>;
  /** Per reimpostare le password (wrangler secret put ADMIN_SECRET). */
  ADMIN_SECRET?: string;
  /** Solo per i test: tempi in millisecondi. */
  BOT_DELAY_MS?: string;
  TRICK_PAUSE_MS?: string;
  TURN_MS?: string;
  NEXT_ROUND_MS?: string;
}

interface Attachment {
  code: string;
  token: string | null;
}

const json = (data: unknown) =>
  new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/new-room') return json({ code: randomRoomCode() });

    if (url.pathname === '/api/records') {
      // Solo le partite dell'account che chiede: il registro completo resta privato.
      const session = bearerToken(request.headers.get('authorization'));
      const account = session ? await env.ACCOUNTS.getByName('global').bySession(session) : null;
      if (!account) return new Response(JSON.stringify({ error: 'Accesso richiesto' }), { status: 401 });
      return json(await env.RECORDS.getByName('global').listFor(account.username));
    }

    if (ACCOUNT_PATHS.has(url.pathname) || url.pathname === PUSH_PATH || isChampionshipsPath(url.pathname)) {
      return env.ACCOUNTS.getByName('global').fetch(request);
    }

    if (url.pathname === '/ws') {
      const code = (url.searchParams.get('room') ?? '').toUpperCase().trim();
      if (!/^[A-Z]{4}$/.test(code)) return new Response('Codice stanza non valido', { status: 400 });
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Serve una connessione WebSocket', { status: 426 });
      }
      return env.ROOMS.getByName(code).fetch(request);
    }

    if (url.pathname.startsWith('/api/')) return new Response('Non trovato', { status: 404 });
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class Room extends DurableObject<Env> {
  /** undefined = non ancora caricata dallo storage; null = stanza inesistente. */
  private core: RoomCore | null | undefined = undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    if (env.BOT_DELAY_MS) ROOM_TIMING.botDelayMs = Number(env.BOT_DELAY_MS);
    if (env.TRICK_PAUSE_MS) ROOM_TIMING.trickPauseMs = Number(env.TRICK_PAUSE_MS);
    if (env.TURN_MS) ROOM_TIMING.turnMs = Number(env.TURN_MS);
    if (env.NEXT_ROUND_MS) ROOM_TIMING.nextRoundMs = Number(env.NEXT_ROUND_MS);
  }

  private readonly host: RoomHost = {
    send: (token, msg) => {
      const text = JSON.stringify(msg);
      for (const ws of this.socketsFor(token)) ws.send(text);
    },
    isConnected: (token) => this.socketsFor(token).length > 0,
    schedule: (delayMs) => {
      void this.ctx.storage.setAlarm(Date.now() + delayMs);
    },
    saveRecord: (record) => {
      this.ctx.waitUntil(this.env.RECORDS.getByName('global').save(record));
    },
    rateGame: (id, ranking, done) => {
      this.ctx.waitUntil(
        this.env.ACCOUNTS.getByName('global')
          .rate(id, ranking)
          .then(async (changes) => {
            done(changes);
            await this.persist();
          })
          .catch((e) => console.error('Elo non registrato:', e)),
      );
    },
    saveToChampionship: (game, done) => {
      this.ctx.waitUntil(
        this.env.ACCOUNTS.getByName('global')
          .addRoomGame(game)
          .then(async () => {
            done();
            await this.persist();
          })
          .catch((e) => console.error('Partita non aggiunta al campionato:', e)),
      );
    },
    announceRoom: (opened) => {
      this.ctx.waitUntil(
        this.env.ACCOUNTS.getByName('global')
          .announceRoom(opened)
          .catch((e) => console.error('Notifiche non inviate:', e)),
      );
    },
  };

  private socketsFor(token: string): WebSocket[] {
    if (!token) return [];
    return this.ctx.getWebSockets().filter((ws) => {
      const a = ws.deserializeAttachment() as Attachment | null;
      return a?.token === token && ws.readyState === WebSocket.OPEN;
    });
  }

  private async load(): Promise<RoomCore | null> {
    if (this.core === undefined) {
      const data = await this.ctx.storage.get<RoomData>('room');
      this.core = data ? new RoomCore(data, this.host) : null;
    }
    return this.core;
  }

  private async persist(): Promise<void> {
    if (this.core) await this.ctx.storage.put('room', this.core.data);
  }

  async fetch(request: Request): Promise<Response> {
    const code = (new URL(request.url).searchParams.get('room') ?? '').toUpperCase();
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ code, token: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment;
    const conn: RoomConnection = {
      account: null,
      get token() {
        return att.token;
      },
      set token(t) {
        att.token = t;
        ws.serializeAttachment(att);
      },
      send: (msg) => ws.send(JSON.stringify(msg)),
    };
    try {
      const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
      const msg = JSON.parse(text) as ClientMessage;
      if ((msg.t === 'create' || msg.t === 'join') && msg.session) {
        conn.account = await this.env.ACCOUNTS.getByName('global').bySession(msg.session);
        if (ws.readyState !== WebSocket.OPEN) return; // uscito nel frattempo
      }
      const core = await this.load();
      this.core = handleRoomMessage(
        core,
        (settings) => new RoomCore(newRoomData(att.code, settings), this.host),
        conn,
        msg,
      );
    } catch (e) {
      conn.send({ t: 'error', message: e instanceof Error ? e.message : String(e) });
    }
    await this.persist();
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      /* già chiuso */
    }
    const att = ws.deserializeAttachment() as Attachment | null;
    const core = await this.load();
    if (core && att?.token && this.socketsFor(att.token).length === 0) {
      core.disconnected(att.token);
      await this.persist();
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1011, 'errore');
  }

  async alarm(): Promise<void> {
    const core = await this.load();
    core?.onTimer();
    await this.persist();
  }
}

export class Records extends DurableObject<Env> {
  async save(record: GameRecord): Promise<void> {
    await this.ctx.storage.put(`rec:${record.id}`, record);
  }

  async list(): Promise<GameRecord[]> {
    const map = await this.ctx.storage.list<GameRecord>({ prefix: 'rec:' });
    return [...map.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  async listFor(username: string): Promise<GameRecord[]> {
    return recordsOfAccount(await this.list(), username);
  }
}

export class Accounts extends DurableObject<Env> {
  private readonly store: AccountStore = {
    get: (key) => this.ctx.storage.get(key),
    putAll: (entries) => this.ctx.storage.put(entries),
    delete: async (key) => {
      await this.ctx.storage.delete(key);
    },
    list: async <T>(prefix: string) => [...(await this.ctx.storage.list<T>({ prefix })).values()],
  };
  private readonly service = new AccountService(this.store);
  /** I campionati stanno qui perché servono gli account (accesso e nomi). */
  private readonly champs = new ChampionshipService(this.store);
  private readonly push = new PushService(this.store);

  fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === PUSH_PATH) return handlePushRequest(this.push, this.service, request);
    if (isChampionshipsPath(new URL(request.url).pathname)) {
      return handleChampionshipRequest(this.champs, this.service, request);
    }
    return handleAccountRequest(this.service, request, this.env.ADMIN_SECRET);
  }

  bySession(session: string): Promise<PublicAccount | null> {
    return this.service.bySession(session);
  }

  rate(gameId: string, ranking: string[][]): Promise<EloChange[]> {
    return this.service.rateGame(gameId, ranking);
  }

  addRoomGame(game: ChampRoomGame): Promise<void> {
    return this.champs.addRoomGame(game);
  }

  announceRoom(opened: RoomOpened): Promise<number> {
    return this.push.roomOpened(opened, this.champs);
  }
}
