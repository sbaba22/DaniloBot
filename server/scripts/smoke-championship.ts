/**
 * Prova di una stanza creata da un campionato, contro un server acceso (crea account veri):
 * due partite di fila con "gioca ancora", entrambe aggiunte da sole al campionato.
 *   MP_URL=http://127.0.0.1:3000 npx tsx scripts/smoke-championship.ts
 */
import WebSocket from 'ws';
import { ChampionshipView, ClientMessage, ServerMessage, legalMovesObs } from '@danilobot/engine';

const URL_ = process.env.MP_URL ?? 'http://127.0.0.1:3000';
const GAMES = 2;
const id = Math.random().toString(36).slice(2, 8);
setTimeout(() => {
  console.error('TIMEOUT');
  process.exit(1);
}, 60_000).unref();

async function api<T>(path: string, session = '', body?: object): Promise<T> {
  const res = await fetch(URL_ + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${session}` },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${await res.text()}`);
  return (await res.json()) as T;
}
const register = async (username: string) =>
  (await api<{ session: string }>('/api/register', '', { username, password: 'password1' })).session;

const [anna, bruno] = [await register(`a_${id}`), await register(`b_${id}`)];
const champ = await api<ChampionshipView>('/api/championships', anna, { name: 'Prova' });
const { code } = await api<{ code: string }>('/api/new-room');

const finished = new Set<string>();
/** Gioca a caso; a partita finita e registrata chiede di giocare ancora. */
function player(first: ClientMessage, onJoined?: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${URL_.replace('http', 'ws')}/ws?room=${code}`);
    const send = (m: ClientMessage) => ws.send(JSON.stringify(m));
    const mine = new Set<string>();
    ws.on('open', () => send(first));
    ws.on('error', reject);
    ws.on('message', (data) => {
      const m = JSON.parse(String(data)) as ServerMessage;
      if (m.t === 'error') reject(new Error(m.message));
      if (m.t === 'joined') onJoined?.();
      if (m.t === 'lobby') {
        const me = m.players[m.you];
        if (me.waiting) send({ t: 'again' });
        else if (me.isHost && m.players.filter((p) => !p.waiting).length === 2) send({ t: 'start' });
      }
      if (m.t !== 'game') return;
      const { obs } = m;
      if (obs.phase === 'gameOver') {
        if (!m.record || !m.champSaved || mine.has(m.record.id)) return;
        mine.add(m.record.id);
        finished.add(m.record.id);
        if (mine.size === GAMES) {
          resolve();
          setTimeout(() => ws.close(), 200);
        } else if (m.host === obs.me) send({ t: 'again' });
      } else if (obs.phase === 'roundOver') {
        if (m.host === obs.me) send({ t: 'nextRound' });
      } else if (obs.toMove === obs.me) {
        const legal = legalMovesObs(obs);
        send({ t: 'move', move: legal[Math.floor(Math.random() * legal.length)] });
      }
    });
  });
}

let second: Promise<void> | undefined;
await new Promise<void>((resolve, reject) => {
  const settings = {
    numPlayers: 3,
    hints: false,
    botLevel: 'facile' as const,
    championship: { code: champ.code, name: champ.name },
  };
  const one = player({ t: 'create', name: 'Anna', settings, session: anna }, () => {
    second ??= player({ t: 'join', name: 'Bruno', session: bruno });
    Promise.all([one, second]).then(() => resolve(), reject);
  });
  one.catch(reject);
});

const after = await api<ChampionshipView>(`/api/championships/${champ.code}`, anna);
const ok =
  after.members.length === 2 &&
  after.games.length === GAMES &&
  after.games.every((g) => finished.has(g.fromApp!) && g.places.length === 2);
console.log(JSON.stringify({ games: after.games.length, members: after.members.map((m) => m.name), ok }));
process.exit(ok ? 0 : 1);
