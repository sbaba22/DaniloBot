/**
 * Server DaniloBot per il PC: serve l'app e gestisce le partite multiplayer.
 * Utile per sviluppare e per giocare sulla wifi di casa; la versione online
 * è in worker/ (Cloudflare). Entrambe usano la stessa logica (engine/src/room.ts).
 *
 *   npm run build      # dalla radice: compila l'app
 *   npm run server     # avvia il server sulla porta 3000
 */

import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  ClientMessage,
  GameRecord,
  ROOM_TIMING,
  RoomConnection,
  RoomCore,
  handleRoomMessage,
  newRoomData,
  randomRoomCode,
  roomReusable,
} from '@danilobot/engine';

const PORT = Number(process.env.PORT ?? 3000);
const here = dirname(fileURLToPath(import.meta.url));
const APP_DIR = join(here, '../../app/dist');
const DATA_DIR = process.env.DATA_DIR ?? join(here, '../data/games');
if (process.env.BOT_DELAY_MS) ROOM_TIMING.botDelayMs = Number(process.env.BOT_DELAY_MS);
if (process.env.TRICK_PAUSE_MS) ROOM_TIMING.trickPauseMs = Number(process.env.TRICK_PAUSE_MS);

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
    scheduleBot: (delay) => {
      if (room.timer) clearTimeout(room.timer);
      room.timer = setTimeout(() => {
        room.timer = null;
        try {
          room.core?.runBot();
        } catch (e) {
          console.error('Errore del bot:', e);
        }
      }, delay);
    },
    saveRecord,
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
  if (url.pathname === '/api/records') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(listRecords()));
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

  socket.on('message', (data) => {
    try {
      room.core = handleRoomMessage(
        room.core,
        (settings) => makeCore(room, code, settings),
        conn,
        JSON.parse(String(data)) as ClientMessage,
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
