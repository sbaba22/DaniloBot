/**
 * Prova delle partite classificate contro un server acceso (PC o wrangler dev):
 * tre account nuovi giocano una partita; si controllano Elo, classifica e accessi.
 * Crea account veri: usarla solo contro un server di prova.
 *
 *   ADMIN_SECRET=... npx tsx scripts/smoke-ranked.ts http://localhost:3000
 */
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { ClientMessage, EloChange, PublicAccount, ServerMessage, legalMovesObs } from '@danilobot/engine';

const base = process.argv[2] ?? 'http://localhost:3000';

async function api(path: string, body?: object, bearer = '') {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${bearer}` },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

const { code } = (await api('/api/new-room')).data as { code: string };

async function connect(first: ClientMessage, onMessage: (m: ServerMessage, send: (m: ClientMessage) => void) => void) {
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?room=${code}`);
  const send = (m: ClientMessage) => ws.send(JSON.stringify(m));
  await new Promise((r) => ws.on('open', r));
  await new Promise<void>((resolve) => {
    ws.on('message', (d) => {
      onMessage(JSON.parse(String(d)) as ServerMessage, send);
      resolve();
    });
    send(first);
  });
  return ws;
}

const suffix = Math.random().toString(36).slice(2, 8);
const users = ['anna', 'bruno', 'carla'].map((n) => `${n}_${suffix}`);
const sessions: string[] = [];
for (const username of users) {
  const r = await api('/api/register', { username, password: 'password1' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  sessions.push(r.data.session);
}
assert.equal((await api('/api/register', { username: users[0], password: 'password1' })).status, 409);
assert.equal((await api('/api/login', { username: users[0], password: 'sbagliata' })).status, 401);

const timeout = setTimeout(() => {
  console.error('TIMEOUT');
  process.exit(1);
}, 50_000);

const sockets: WebSocket[] = [];
const elo = await new Promise<EloChange[]>((resolve, reject) => {
  const player = (isHost: boolean) => (m: ServerMessage, send: (m: ClientMessage) => void) => {
    if (m.t === 'error') reject(new Error(m.message));
    if (m.t === 'lobby' && isHost && m.players.length === 3) send({ t: 'start' });
    if (m.t !== 'game') return;
    assert.equal(m.settings.hints, false);
    const { obs } = m;
    if (m.elo) resolve(m.elo);
    if (obs.phase === 'roundOver' && isHost) send({ t: 'nextRound' });
    if ((obs.phase === 'declare' || obs.phase === 'play') && obs.toMove === obs.me) {
      assert.ok(m.msLeft! > 0);
      const legal = legalMovesObs(obs);
      send({ t: 'move', move: legal[Math.floor(Math.random() * legal.length)] });
    }
  };
  void (async () => {
    const settings = { numPlayers: 4, hints: true, botLevel: 'facile' as const, ranked: true };
    sockets.push(await connect({ t: 'create', name: '', settings, session: sessions[0] }, player(true)));
    // Senza account non si entra.
    let refused = '';
    const guest = await connect({ t: 'join', name: 'Ospite' }, (m) => m.t === 'error' && (refused = m.message));
    assert.match(refused, /account/);
    guest.close();
    sockets.push(await connect({ t: 'join', name: '', session: sessions[1] }, player(false)));
    sockets.push(await connect({ t: 'join', name: '', session: sessions[2] }, player(false)));
  })().catch(reject);
});
clearTimeout(timeout);
sockets.forEach((ws) => ws.close());

assert.deepEqual(elo.map((c) => c.username).sort(), users);
const board = (await api('/api/leaderboard')).data as PublicAccount[];
for (const [i, username] of users.entries()) {
  const change = elo.find((c) => c.username === username)!;
  const me = (await api('/api/me', undefined, sessions[i])).data as PublicAccount;
  assert.equal(me.elo, change.after);
  assert.equal(me.games, 1);
  assert.deepEqual(board.find((a) => a.username === username), me);
}

if (process.env.ADMIN_SECRET) {
  const r = await api('/api/admin/reset-password', { username: users[0] }, process.env.ADMIN_SECRET);
  assert.equal(r.status, 200);
  assert.equal((await api('/api/me', undefined, sessions[0])).status, 401);
  assert.equal((await api('/api/login', { username: users[0], password: r.data.password })).status, 200);
}
console.log('OK', elo.map((c) => `${c.place}° ${c.username} ${c.before}→${c.after}`).join(', '));
