/**
 * Server DaniloBot per il PC: serve l'app e gestisce le partite multiplayer.
 * Utile per sviluppare e per giocare sulla wifi di casa; la versione online
 * è in worker/ (Cloudflare). Entrambe usano la stessa logica (engine/src/room.ts).
 *
 *   npm run build      # dalla radice: compila l'app
 *   npm run server     # avvia il server sulla porta 3000
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  ACCOUNT_PATHS,
  AccountService,
  AccountStore,
  ChampionshipService,
  handleChampionshipRequest,
  isChampionshipsPath,
  ClientMessage,
  PUSH_PATH,
  PushService,
  handlePushRequest,
  GameRecord,
  ROOM_TIMING,
  RoomConnection,
  RoomCore,
  bearerToken,
  handleAccountRequest,
  handleRoomMessage,
  newRoomData,
  randomRoomCode,
  recordsOfAccount,
  roomReusable,
} from '@danilobot/engine';

const PORT = Number(process.env.PORT ?? 3000);
const here = dirname(fileURLToPath(import.meta.url));
const APP_DIR = join(here, '../../app/dist');
const DATA_DIR = process.env.DATA_DIR ?? join(here, '../data/games');
if (process.env.BOT_DELAY_MS) ROOM_TIMING.botDelayMs = Number(process.env.BOT_DELAY_MS);
if (process.env.TRICK_PAUSE_MS) ROOM_TIMING.trickPauseMs = Number(process.env.TRICK_PAUSE_MS);

if (process.env.TURN_MS) ROOM_TIMING.turnMs = Number(process.env.TURN_MS);
if (process.env.NEXT_ROUND_MS) ROOM_TIMING.nextRoundMs = Number(process.env.NEXT_ROUND_MS);
const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE ?? join(DATA_DIR, '../accounts.json');

mkdirSync(DATA_DIR, { recursive: true });

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};

function saveRecord(r: GameRecord): void {
  writeFileSync(join(DATA_DIR, `${r.id}.json`), JSON.stringify(r, null, 2));
}

function listRecords(): GameRecord[] {
  return readdirSync(DATA_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(DATA_DIR, f), 'utf8')) as GameRecord)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

// ---------- Account ----------

/** Archivio degli account in un unico file JSON (basta per pochi amici). */
function fileStore(path: string): AccountStore {
  const data = new Map<string, unknown>(
    existsSync(path) ? Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : [],
  );
  const save = () => {
    // Prima un file temporaneo: un'interruzione a metà non rovina gli account.
    writeFileSync(`${path}.tmp`, JSON.stringify(Object.fromEntries(data)), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  };
  return {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    putAll: async (entries) => {
      for (const [k, v] of Object.entries(entries)) data.set(k, v);
      save();
    },
    delete: async (key) => {
      if (data.delete(key)) save();
    },
    list: async <T>(prefix: string) => [...data].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v as T),
  };
}

const accountStore = fileStore(ACCOUNTS_FILE);
const accounts = new AccountService(accountStore);
const champs = new ChampionshipService(accountStore);
const push = new PushService(accountStore);

async function accountApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 8192) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(chunk);
  }
  const method = req.method ?? 'GET';
  const request = new Request(url, {
    method,
    headers: { authorization: req.headers.authorization ?? '' },
    body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks).toString('utf8'),
  });
  const reply = isChampionshipsPath(url.pathname)
    ? await handleChampionshipRequest(champs, accounts, request)
    : url.pathname === PUSH_PATH
      ? await handlePushRequest(push, accounts, request)
      : await handleAccountRequest(accounts, request, process.env.ADMIN_SECRET);
  res.writeHead(reply.status, Object.fromEntries(reply.headers));
  res.end(await reply.text());
}

// ---------- Stanze ----------

interface LiveRoom {
  core: RoomCore | null;
  sockets: Map<string, WebSocket>;
  timer: NodeJS.Timeout | null;
}

const rooms = new Map<string, LiveRoom>();

function liveRoom(code: string): LiveRoom {
  let r = rooms.get(code);
  if (!r) {
    r = { core: null, sockets: new Map(), timer: null };
    rooms.set(code, r);
  }
  return r;
}

function makeCore(room: LiveRoom, code: string, settings: Parameters<typeof newRoomData>[1]): RoomCore {
  return new RoomCore(newRoomData(code, settings), {
    send: (token, msg) => {
      const ws = room.sockets.get(token);
      if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    },
    isConnected: (token) => room.sockets.get(token)?.readyState === 1,
    schedule: (delay) => {
      if (room.timer) clearTimeout(room.timer);
      room.timer = setTimeout(() => {
        room.timer = null;
        try {
          room.core?.onTimer();
        } catch (e) {
          console.error('Errore del timer:', e);
        }
      }, delay);
    },
    saveRecord,
    rateGame: (id, ranking, done) => {
      accounts.rateGame(id, ranking).then(done, (e) => console.error('Elo non registrato:', e));
    },
    saveToChampionship: (game, done) => {
      champs.addRoomGame(game).then(done, (e) => console.error('Partita non aggiunta al campionato:', e));
    },
    announceRoom: (opened) => {
      push.roomOpened(opened, champs).catch((e) => console.error('Notifiche non inviate:', e));
    },
  });
}

function freeCode(): string {
  for (;;) {
    const code = randomRoomCode();
    if (roomReusable(rooms.get(code)?.core?.data)) return code;
  }
}

// ---------- HTTP ----------

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (ACCOUNT_PATHS.has(url.pathname) || url.pathname === PUSH_PATH || isChampionshipsPath(url.pathname)) {
    accountApi(req, res, url).catch((e) => {
      console.error('Errore account:', e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    return;
  }
  if (url.pathname === '/api/records') {
    // Solo le partite dell'account che chiede: il registro completo resta privato.
    const session = bearerToken(req.headers.authorization);
    (session ? accounts.bySession(session) : Promise.resolve(null)).then(
      (account) => {
        if (!account) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Accesso richiesto' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(recordsOfAccount(listRecords(), account.username)));
      },
      () => {
        res.writeHead(500);
        res.end();
      },
    );
    return;
  }
  if (url.pathname === '/api/new-room') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: freeCode() }));
    return;
  }
  if (!existsSync(APP_DIR)) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    res.end("App non compilata: esegui 'npm run build' nella cartella del progetto.");
    return;
  }
  let file = normalize(join(APP_DIR, decodeURIComponent(url.pathname)));
  if (!file.startsWith(APP_DIR) || !existsSync(file) || statSync(file).isDirectory()) {
    file = join(APP_DIR, 'index.html');
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});

// ---------- WebSocket ----------

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (socket, req) => {
  const code = new URL(req.url ?? '', 'http://x').searchParams.get('room')?.toUpperCase().trim() ?? '';
  if (!/^[A-Z]{4}$/.test(code)) {
    socket.send(JSON.stringify({ t: 'error', message: 'Codice stanza non valido' }));
    socket.close();
    return;
  }
  const room = liveRoom(code);
  // Quando il giocatore ottiene un token, il socket viene registrato per quel token.
  let token: string | null = null;
  const conn: RoomConnection = {
    get token() {
      return token;
    },
    set token(t) {
      if (token && room.sockets.get(token) === socket) room.sockets.delete(token);
      token = t;
      if (t) room.sockets.set(t, socket);
    },
    send: (msg) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    },
  };

  socket.on('message', async (data) => {
    try {
      const msg = JSON.parse(String(data)) as ClientMessage;
      if (msg.t === 'create' || msg.t === 'join') {
        conn.account = await accounts.bySession(msg.session);
        if (socket.readyState !== socket.OPEN) return; // uscito nel frattempo
      }
      room.core = handleRoomMessage(
        room.core,
        (settings) => makeCore(room, code, settings),
        conn,
        msg,
      );
    } catch (e) {
      conn.send({ t: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  });

  socket.on('close', () => {
    if (token && room.sockets.get(token) === socket) {
      room.sockets.delete(token);
      room.core?.disconnected(token);
    }
  });
});

// Pulizia delle stanze abbandonate
setInterval(() => {
  for (const [code, room] of rooms) {
    const idle = Date.now() - (room.core?.data.lastActivity ?? 0);
    if (room.sockets.size === 0 && (idle > 10 * 60 * 1000 || !room.core)) {
      if (room.timer) clearTimeout(room.timer);
      rooms.delete(code);
    }
  }
}, 60 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`DaniloBot server sulla porta ${PORT}`);
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:${PORT}`);
    }
  }
});
