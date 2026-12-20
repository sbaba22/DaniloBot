/**
 * Prova di fumo del server: due "umani" simulati creano/entrano in una stanza
 * da 4 (2 bot), giocano mosse legali a caso fino alla fine della partita.
 *
 *   npx tsx scripts/smoke.ts [http://localhost:3000]
 */
import WebSocket from 'ws';
import { ServerMessage, legalMovesObs } from '@danilobot/engine';

const base = process.argv[2] ?? 'http://localhost:3000';
const { code } = (await (await fetch(`${base}/api/new-room`)).json()) as { code: string };
const url = `${base.replace(/^http/, 'ws')}/ws?room=${code}`;

function client(name: string) {
  const ws = new WebSocket(url);
  const inbox: ServerMessage[] = [];
  let resolveNext: ((m: ServerMessage) => void) | null = null;
  ws.on('message', (d) => {
    const m = JSON.parse(String(d)) as ServerMessage;
    if (resolveNext) {
      const r = resolveNext;
      resolveNext = null;
      r(m);
    } else inbox.push(m);
  });
  const next = () =>
    new Promise<ServerMessage>((res) => {
      const m = inbox.shift();
      if (m) res(m);
      else resolveNext = res;
    });
  const open = new Promise((r) => ws.on('open', r));
  return { ws, name, next, open, send: (o: object) => ws.send(JSON.stringify(o)) };
}

const a = client('Anna');
const b = client('Bruno');
await Promise.all([a.open, b.open]);

a.send({ t: 'create', name: 'Anna', settings: { numPlayers: 4, hints: true, botLevel: 'facile' } });
const joined = await a.next();
if (joined.t !== 'joined') throw new Error('atteso joined: ' + JSON.stringify(joined));
console.log('stanza', joined.code);
await a.next(); // lobby
b.send({ t: 'join', name: 'Bruno' });

let gameOver = false;
let moves = 0;
let rounds = 0;
let errors = 0;

async function run(c: ReturnType<typeof client>, isHost: boolean) {
  while (!gameOver) {
    const m = await c.next();
    if (m.t === 'error') {
      errors++;
      console.log(c.name, 'errore:', m.message);
      continue;
    }
    if (m.t === 'lobby' && isHost && m.players.length === 2) c.send({ t: 'start' });
    if (m.t !== 'game') continue;
    const { obs } = m;
    if (obs.phase === 'gameOver') {
      gameOver = true;
      console.log(`${c.name}: fine partita, vince ${m.names[obs.winner!]}`);
      break;
    }
    if (obs.phase === 'roundOver' && isHost) {
      rounds++;
      c.send({ t: 'nextRound' });
      continue;
    }
    if ((obs.phase === 'declare' || obs.phase === 'play') && obs.toMove === obs.me) {
      // Le carte altrui non devono mai arrivare al client (tranne nel round da 1 carta).
      obs.knownHands.forEach((h, p) => {
        if (h && h.length > 0 && p !== obs.me && obs.cardsPerPlayer > 1) throw new Error('Carte altrui visibili!');
      });
      const legal = legalMovesObs(obs);
      c.send({ t: 'move', move: legal[Math.floor(Math.random() * legal.length)] });
      moves++;
    }
  }
}

const timeout = setTimeout(() => {
  console.log('TIMEOUT');
  process.exit(1);
}, 300_000);
await Promise.all([run(a, true), run(b, false)]);
clearTimeout(timeout);
console.log(JSON.stringify({ moves, rounds, errors }));
a.ws.close();
b.ws.close();
