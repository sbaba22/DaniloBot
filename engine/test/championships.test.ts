import { describe, expect, it } from 'vitest';
import { AccountService, AccountStore } from '../src/accounts';
import { ChampionshipService, handleChampionshipRequest } from '../src/championships';

function setup() {
  const data = new Map<string, unknown>();
  const store: AccountStore = {
    get: async <T>(k: string) => structuredClone(data.get(k)) as T | undefined,
    putAll: async (e) => void Object.entries(e).forEach(([k, v]) => data.set(k, structuredClone(v))),
    delete: async (k) => void data.delete(k),
    list: async <T>(p: string) => [...data].filter(([k]) => k.startsWith(p)).map(([, v]) => structuredClone(v) as T),
  };
  return { accounts: new AccountService(store), champs: new ChampionshipService(store) };
}

const me = (username: string) => ({ username, elo: 1000, sd: 120, games: 0, wins: 0 });

describe('campionati', () => {
  it('crea, aggiunge giocatori senza account e partite, e calcola la classifica', async () => {
    const { champs } = setup();
    const anna = me('anna');
    let c = await champs.create(anna, '  Natale  2026 ');
    expect(c.name).toBe('Natale 2026');
    expect(c.code).toMatch(/^[A-Z0-9]{6}$/);
    c = (await champs.act(anna, c.code, { action: 'addMember', name: 'Zio Pino' }))!;
    c = (await champs.act(anna, c.code, { action: 'addMember', name: 'Nonna' }))!;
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
    expect(c.games[0].addedBy).toBe('anna');
    expect(c.standings[0]).toMatchObject({ name: 'Zio Pino', games: 3, wins: 3, provisional: true });
    expect(c.standings[0].rating).toBeGreaterThan(1000);
  });

  it('correggere, cancellare e rinominare; i dati sbagliati vengono rifiutati', async () => {
    const { champs } = setup();
    const anna = me('anna');
    let c = await champs.create(anna, 'Prova');
    c = (await champs.act(anna, c.code, { action: 'addMember', name: 'Bruno' }))!;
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
    expect(c.games[0]).toMatchObject({ playedAt: '2026-12-02', editedBy: 'anna', note: 'vinceva Bruno' });
    expect(c.standings[0].name).toBe('Bruno');
    await expect(bad({ action: 'removeMember', member: b })).rejects.toThrow('partite');
    c = (await champs.act(anna, c.code, { action: 'editMember', member: b, name: 'Bruno B.' }))!;
    c = (await champs.act(anna, c.code, { action: 'removeGame', game: g }))!;
    c = (await champs.act(anna, c.code, { action: 'removeMember', member: b }))!;
    c = (await champs.act(anna, c.code, { action: 'rename', name: 'Prova 2' }))!;
    expect(c.members).toHaveLength(1);
    expect(c.name).toBe('Prova 2');
  });

  it('si entra col codice, anche prendendo il posto di un nome; solo chi crea elimina', async () => {
    const { champs } = setup();
    const anna = me('anna');
    const bruno = me('bruno');
    let c = await champs.create(anna, 'Prova');
    c = (await champs.act(anna, c.code, { action: 'addMember', name: 'Bruno' }))!;
    await expect(champs.act(bruno, c.code, { action: 'rename', name: 'x' })).rejects.toThrow('Entra');
    c = (await champs.act(bruno, c.code.toLowerCase(), { action: 'join', member: c.members[1].id }))!;
    expect(c.members[1]).toMatchObject({ name: 'Bruno', account: 'bruno' });
    expect(await champs.mine(bruno)).toEqual([{ code: c.code, name: 'Prova', owner: 'anna', members: 2, games: 0 }]);
    await expect(champs.act(bruno, c.code, { action: 'delete' })).rejects.toThrow('Solo chi');
    expect(await champs.act(anna, c.code, { action: 'delete' })).toBeNull();
    await expect(champs.get(c.code)).rejects.toThrow('non trovato');
  });

  it('API: serve l’accesso', async () => {
    const { accounts, champs } = setup();
    const { session } = await accounts.register('Anna', 'password1');
    const call = (path: string, body?: object, auth = session) =>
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
    const created = await (await call('/api/championships', { name: 'Online' })).json();
    expect(created.owner).toBe('Anna');
    const list = await (await call('/api/championships')).json();
    expect(list).toHaveLength(1);
    const one = await call(`/api/championships/${created.code}`);
    expect((await one.json()).standings).toHaveLength(1);
    expect((await call('/api/championships/NOPE00')).status).toBe(404);
  });
});
