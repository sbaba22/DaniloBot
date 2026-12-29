import { describe, expect, it } from 'vitest';
import { AccountService, AccountStore } from '../src/accounts';
import { ChampionshipService, handleChampionshipRequest } from '../src/championships';
import { accountPlacings, finishingOrder, newRecord, roundRecord } from '../src/records';
import { mulberry32 } from '../src/rng';
import { applyMove, legalMoves, newGame, nextRound } from '../src/rules';

async function setup(...users: string[]) {
  const data = new Map<string, unknown>();
  const store: AccountStore = {
    get: async <T>(k: string) => structuredClone(data.get(k)) as T | undefined,
    putAll: async (e) => void Object.entries(e).forEach(([k, v]) => data.set(k, structuredClone(v))),
    delete: async (k) => void data.delete(k),
    list: async <T>(p: string) => [...data].filter(([k]) => k.startsWith(p)).map(([, v]) => structuredClone(v) as T),
  };
  const accounts = new AccountService(store);
  const sessions: Record<string, string> = {};
  for (const u of users) sessions[u] = (await accounts.register(u, 'password1')).session;
  return { accounts, champs: new ChampionshipService(store), sessions };
}

const me = (username: string) => ({ username, elo: 1000, sd: 120, games: 0, wins: 0 });

describe('campionati', () => {
  it('crea, aggiunge giocatori per nome utente e partite, e calcola la classifica', async () => {
    const { champs } = await setup('Anna', 'Pino', 'Nonna');
    const anna = me('Anna');
    let c = await champs.create(anna, '  Natale  2026 ');
    expect(c.name).toBe('Natale 2026');
    expect(c.code).toMatch(/^[A-Z0-9]{6}$/);
    c = (await champs.act(anna, c.code, { action: 'addMember', username: 'pino' }))!;
    c = (await champs.act(anna, c.code, { action: 'addMember', username: 'Nonna' }))!;
    expect(c.members.map((m) => m.name)).toEqual(['Anna', 'Pino', 'Nonna']);
    await expect(champs.act(anna, c.code, { action: 'addMember', username: 'PINO' })).rejects.toThrow('già nel');
    await expect(champs.act(anna, c.code, { action: 'addMember', username: 'Zio' })).rejects.toThrow('Nessun account');
    const [a, pino, nonna] = c.members.map((m) => m.id);
    for (let i = 0; i < 3; i++) {
      c = (await champs.act(anna, c.code, {
        action: 'addGame',
        playedAt: '2026-12-24',
        places: [
          { member: nonna, place: 3 },
          { member: pino, place: 1 },
          { member: a, place: 3 },
        ],
      }))!;
    }
    // Piazzamenti normalizzati: 1, 2, 2
    expect(c.games[0].places).toEqual([
      { member: pino, place: 1 },
      { member: nonna, place: 2 },
      { member: a, place: 2 },
    ]);
    expect(c.games[0].addedBy).toBe('Anna');
    expect(c.standings[0]).toMatchObject({ name: 'Pino', games: 3, wins: 3, provisional: true });
    expect(c.standings[0].rating).toBeGreaterThan(1000);
  });

  it('correggere, cancellare e rinominare; i dati sbagliati vengono rifiutati', async () => {
    const { champs } = await setup('Anna', 'Bruno');
    const anna = me('Anna');
    let c = await champs.create(anna, 'Prova');
    c = (await champs.act(anna, c.code, { action: 'addMember', username: 'Bruno' }))!;
    const [a, b] = c.members.map((m) => m.id);
    const bad = (body: Record<string, unknown>) => champs.act(anna, c.code, body);
    await expect(bad({ action: 'addGame', playedAt: '2026-13-45', places: [] })).rejects.toThrow('Data');
    await expect(bad({ action: 'addGame', playedAt: '2026-12-01', places: [{ member: a, place: 1 }] })).rejects.toThrow(
      'almeno 2',
    );
    await expect(
      bad({ action: 'addGame', playedAt: '2026-12-01', places: [{ member: a, place: 1 }, { member: 'x', place: 2 }] }),
    ).rejects.toThrow('sconosciuto');
    c = (await champs.act(anna, c.code, {
      action: 'addGame',
      playedAt: '2026-12-01',
      places: [
        { member: a, place: 1 },
        { member: b, place: 2 },
      ],
    }))!;
    const g = c.games[0].id;
    c = (await champs.act(anna, c.code, {
      action: 'editGame',
      game: g,
      playedAt: '2026-12-02',
      places: [
        { member: a, place: 2 },
        { member: b, place: 1 },
      ],
      note: 'vinceva Bruno',
    }))!;
    expect(c.games[0]).toMatchObject({ playedAt: '2026-12-02', editedBy: 'Anna', note: 'vinceva Bruno' });
    expect(c.standings[0].name).toBe('Bruno');
    await expect(bad({ action: 'removeMember', member: b })).rejects.toThrow('partite');
    c = (await champs.act(anna, c.code, { action: 'removeGame', game: g }))!;
    c = (await champs.act(anna, c.code, { action: 'removeMember', member: b }))!;
    c = (await champs.act(anna, c.code, { action: 'rename', name: 'Prova 2' }))!;
    expect(c.members).toHaveLength(1);
    expect(c.name).toBe('Prova 2');
  });

  it('si entra col codice; solo chi crea elimina', async () => {
    const { champs } = await setup('Anna', 'Bruno');
    const anna = me('Anna');
    const bruno = me('Bruno');
    let c = await champs.create(anna, 'Prova');
    await expect(champs.act(bruno, c.code, { action: 'rename', name: 'x' })).rejects.toThrow('Entra');
    c = (await champs.act(bruno, c.code.toLowerCase(), { action: 'join' }))!;
    c = (await champs.act(bruno, c.code, { action: 'join' }))!;
    expect(c.members.map((m) => m.account)).toEqual(['Anna', 'Bruno']);
    expect(await champs.mine(bruno)).toEqual([{ code: c.code, name: 'Prova', owner: 'Anna', members: 2, games: 0 }]);
    await expect(champs.act(bruno, c.code, { action: 'delete' })).rejects.toThrow('Solo chi');
    expect(await champs.act(anna, c.code, { action: 'delete' })).toBeNull();
    await expect(champs.get(c.code)).rejects.toThrow('non trovato');
  });

  it('concluso: vince il primo, non si modifica, si può riaprire', async () => {
    const { champs } = await setup('Anna', 'Bruno', 'Carla');
    const [anna, bruno] = [me('Anna'), me('Bruno')];
    let c = await champs.create(anna, 'Coppa');
    c = (await champs.act(bruno, c.code, { action: 'join' }))!;
    await expect(champs.act(anna, c.code, { action: 'finish' })).rejects.toThrow('almeno 10 partite');
    c = (await champs.act(anna, c.code, { action: 'addMember', username: 'Carla' }))!;
    const [a, b, carla] = c.members.map((m) => m.id);
    const add = {
      action: 'addGame',
      playedAt: '2026-12-24',
      places: [{ member: b, place: 1 }, { member: a, place: 2 }],
    };
    for (let i = 0; i < 9; i++) await champs.act(anna, c.code, add);
    await expect(champs.act(anna, c.code, { action: 'finish' })).rejects.toThrow('almeno 10 partite');
    // Carla è prima, ma ha giocato solo una partita.
    const places = [carla, b, a].map((member, i) => ({ member, place: i + 1 }));
    c = (await champs.act(anna, c.code, { ...add, places }))!;
    await expect(champs.act(bruno, c.code, { action: 'finish' })).rejects.toThrow('Solo chi lo ha creato');
    c = (await champs.act(anna, c.code, { action: 'finish' }))!;
    expect(c.closed!.wonBy).toEqual(['Bruno']);
    expect((await champs.mine(bruno))[0].wonBy).toEqual(['Bruno']);
    await expect(champs.act(anna, c.code, add)).rejects.toThrow('concluso');
    await expect(champs.act(bruno, c.code, { action: 'reopen' })).rejects.toThrow('Solo chi lo ha creato');
    c = (await champs.act(anna, c.code, { action: 'reopen' }))!;
    expect(c.closed).toBeUndefined();
    expect((await champs.act(anna, c.code, add))!.games).toHaveLength(11);
  });

  it('importa una partita giocata nell’app, una volta sola, aggiungendo chi manca', async () => {
    const { champs } = await setup('Anna', 'Bruno', 'Carla');
    const anna = me('Anna');
    let c = await champs.create(anna, 'Prova');
    const game = {
      action: 'addAppGame' as const,
      recordId: 'rec-1',
      playedAt: '2026-12-20',
      placings: [
        { account: 'carla', place: 1 },
        { account: 'Anna', place: 2 },
        { account: 'Bruno', place: 2 },
      ],
    };
    c = (await champs.act(anna, c.code, game))!;
    expect(c.members.map((m) => m.name)).toEqual(['Anna', 'Carla', 'Bruno']);
    expect(c.games[0]).toMatchObject({ fromApp: 'rec-1', playedAt: '2026-12-20' });
    expect(c.standings[0].name).toBe('Carla');
    await expect(champs.act(anna, c.code, game)).rejects.toThrow('già nel campionato');
  });

  it('partita creata dal campionato: si aggiunge una volta sola, nel giorno italiano', async () => {
    const { champs } = await setup('Anna', 'Bruno');
    const { code } = await champs.create(me('Anna'), 'Prova');
    const game = {
      code,
      by: 'Anna',
      recordId: 'rec-9',
      startedAt: '2026-12-24T23:30:00Z',
      placings: [
        { account: 'Bruno', place: 1 },
        { account: 'Anna', place: 2 },
      ],
    };
    await Promise.all([champs.addRoomGame(game), champs.addRoomGame(game)]);
    await champs.addRoomGame(game);
    const c = await champs.get(code);
    expect(c.games).toHaveLength(1);
    expect(c.games[0]).toMatchObject({ playedAt: '2026-12-25', addedBy: 'Anna', fromApp: 'rec-9' });
    expect(c.members).toHaveLength(2);
  });

  it('API: serve l’accesso', async () => {
    const { accounts, champs, sessions } = await setup('Anna');
    const call = (path: string, body?: object, auth = sessions.Anna) =>
      handleChampionshipRequest(
        champs,
        accounts,
        new Request(`http://x${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { authorization: `Bearer ${auth}` },
          body: body && JSON.stringify(body),
        }),
      );
    expect((await call('/api/championships', undefined, 'nope')).status).toBe(401);
    const created = (await (await call('/api/championships', { name: 'Online' })).json()) as { owner: string; code: string };
    expect(created.owner).toBe('Anna');
    expect(await (await call('/api/championships')).json()).toHaveLength(1);
    const one = (await (await call(`/api/championships/${created.code}`)).json()) as { standings: unknown[] };
    expect(one.standings).toHaveLength(1);
    expect((await call('/api/championships/NOPE00')).status).toBe(404);
  });
});

describe('ordine di arrivo dalle partite dell’app', () => {
  it('ricostruisce chi è uscito per primo, con il vincitore in testa', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = mulberry32(seed);
      const n = 3 + (seed % 4);
      const s = newGame(n, rng);
      const rec = newRecord('multiplayer', Array.from({ length: n }, (_, p) => ({ name: `p${p}`, kind: 'human' as const, account: `u${p}` })));
      let hands = s.hands.map((h) => h.slice());
      const outRound = new Array<number>(n).fill(Infinity);
      while (s.phase !== 'gameOver') {
        if (s.phase === 'roundOver') {
          nextRound(s, rng);
          hands = s.hands.map((h) => h.slice());
        }
        const moves = legalMoves(s);
        applyMove(s, moves[Math.floor(rng() * moves.length)]);
        const phase: string = s.phase;
        if (phase === 'roundOver' || phase === 'gameOver') {
          rec.rounds.push(roundRecord(s, hands));
          s.alive.forEach((a, p) => !a && outRound[p] === Infinity && (outRound[p] = s.roundIndex));
        }
      }
      rec.winner = s.winner;
      const order = finishingOrder(rec)!;
      expect(order[0]).toEqual([s.winner]);
      expect(order.flat().sort()).toEqual([...Array(n).keys()]);
      // Chi è uscito prima è più in basso in classifica.
      const pos = (p: number) => order.findIndex((g) => g.includes(p));
      for (let p = 0; p < n; p++) for (let q = 0; q < n; q++) {
        if (outRound[p] < outRound[q]) expect(pos(p)).toBeGreaterThan(pos(q));
      }
    }
  });

  it('tiene solo chi ha un account; partita non finita = niente', () => {
    const rec = newRecord('multiplayer', [
      { name: 'Anna', kind: 'human', account: 'Anna' },
      { name: 'Bot 1', kind: 'bot' },
      { name: 'Ospite', kind: 'human' },
    ]);
    rec.rounds = [
      { roundIndex: 0, cardsPerPlayer: 6, dealer: 0, hands: [], declarations: [], tricksWon: [], livesLost: [3, 0, 0] },
      { roundIndex: 1, cardsPerPlayer: 5, dealer: 1, hands: [], declarations: [], tricksWon: [], livesLost: [0, 3, 1] },
    ];
    expect(accountPlacings(rec)).toBeNull();
    rec.winner = 2;
    expect(finishingOrder(rec)).toEqual([[2], [1], [0]]);
    expect(accountPlacings(rec)).toEqual([{ account: 'Anna', place: 1 }]);
  });
});
