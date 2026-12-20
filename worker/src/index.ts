/**
 * DaniloBot online su Cloudflare.
 *
 * - L'app (app/dist) è servita come file statici.
 * - Ogni stanza è un Durable Object identificato dal suo codice: tiene lo
 *   stato della partita, lo salva a ogni mossa (così sopravvive se Cloudflare
 *   la "addormenta") e fa giocare i bot tramite allarmi programmati.
 * - Il registro delle partite sta in un unico Durable Object "Records".
 *
 * La logica di gioco è la stessa del server per PC (engine/src/room.ts).
 */

import { DurableObject } from 'cloudflare:workers';
import {
  ClientMessage,
  GameRecord,
  RoomConnection,
  RoomCore,
  RoomData,
  RoomHost,
  ROOM_TIMING,
  handleRoomMessage,
  newRoomData,
  randomRoomCode,
} from '@danilobot/engine';

interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace<Room>;
  RECORDS: DurableObjectNamespace<Records>;
  /** Solo per i test: pause dei bot in millisecondi. */
  BOT_DELAY_MS?: string;
  TRICK_PAUSE_MS?: string;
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
      return json(await env.RECORDS.getByName('global').list());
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
  }

  private readonly host: RoomHost = {
    send: (token, msg) => {
      const text = JSON.stringify(msg);
      for (const ws of this.socketsFor(token)) ws.send(text);
    },
    isConnected: (token) => this.socketsFor(token).length > 0,
    scheduleBot: (delayMs) => {
      void this.ctx.storage.setAlarm(Date.now() + delayMs);
    },
    saveRecord: (record) => {
      this.ctx.waitUntil(this.env.RECORDS.getByName('global').save(record));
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
    const core = await this.load();
    const att = ws.deserializeAttachment() as Attachment;
    const conn: RoomConnection = {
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
      this.core = handleRoomMessage(
        core,
        (settings) => new RoomCore(newRoomData(att.code, settings), this.host),
        conn,
        JSON.parse(text) as ClientMessage,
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
    core?.runBot();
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
}
