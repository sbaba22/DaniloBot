import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountService, AccountStore, handleAccountRequest } from '../src/accounts';
import { PRIOR_SD, computeRatings, placesFromRanking } from '../src/elo';

function memoryStore() {
  const data = new Map<string, unknown>();
  const store: AccountStore = {
    get: async <T>(k: string) => data.get(k) as T | undefined,
    putAll: async (e) => void Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    delete: async (k) => void data.delete(k),
    list: async <T>(p: string) => [...data].filter(([k]) => k.startsWith(p)).map(([, v]) => v as T),
  };
  return { data, store };
}

afterEach(() => vi.useRealTimers());

const game = (...ids: string[][]) => [...placesFromRanking(ids)].map(([id, place]) => ({ id, place }));

describe('punteggio sullo storico', () => {
  it('senza partite tutti a 1000 con l’incertezza iniziale', () => {
    const r = computeRatings([], ['a']).get('a')!;
    expect(r).toEqual({ id: 'a', rating: 1000, sd: PRIOR_SD, games: 0, wins: 0 });
  });

  it('chi vince sale, simmetrico, e l’incertezza cala con le partite', () => {
    const one = computeRatings([game(['a'], ['b'], ['c'])]);
    expect(one.get('a')!.rating).toBeGreaterThan(1000);
    expect(one.get('b')!.rating).toBe(1000);
    expect(one.get('a')!.rating - 1000).toBe(1000 - one.get('c')!.rating);
    const many = computeRatings(Array.from({ length: 20 }, () => game(['a'], ['b'], ['c'])));
    expect(many.get('a')!.rating).toBeGreaterThan(one.get('a')!.rating);
    expect(many.get('a')!.sd).toBeLessThan(one.get('a')!.sd);
    expect(many.get('a')!.wins).toBe(20);
  });

  it('due partite fortunate pesano meno di tante: la stima parte dalla media', () => {
    const lucky = computeRatings([game(['x'], ['b'], ['c']), game(['x'], ['b'], ['c'])]).get('x')!;
    expect(lucky.rating).toBeLessThan(1100);
  });

  it('l’ordine delle partite non conta e battere un forte vale di più', () => {
    const g = [game(['a'], ['b']), game(['b'], ['c']), game(['c'], ['a']), game(['a'], ['c'])];
    const r1 = computeRatings(g);
    const r2 = computeRatings(g.slice().reverse());
    for (const id of ['a', 'b', 'c']) expect(r1.get(id)!.rating).toBe(r2.get(id)!.rating);
    // d batte una sola volta un giocatore forte, e batte una sola volta uno debole
    const base = Array.from({ length: 10 }, () => game(['s'], ['w']));
    const vsStrong = computeRatings([...base, game(['d'], ['s'])]).get('d')!.rating;
    const vsWeak = computeRatings([...base, game(['d'], ['w'])]).get('d')!.rating;
    expect(vsStrong).toBeGreaterThan(vsWeak);
  });

  it('pari merito', () => {
    const r = computeRatings([game(['a'], ['b', 'c'])]);
    expect(r.get('b')!.rating).toBe(r.get('c')!.rating);
    expect(r.get('b')!.rating).toBeLessThan(1000);
  });

  it('assegna i piazzamenti saltando i pari merito', () => {
    expect([...placesFromRanking([['a'], ['b', 'c'], ['d']]).values()]).toEqual([1, 2, 2, 4]);
  });
});

describe('account', () => {
  it('registra, accede e non salva password o sessioni in chiaro', async () => {
    const { data, store } = memoryStore();
    const s = new AccountService(store);
    const { session } = await s.register('Danilo', 'passwordsegreta');
    expect((await s.bySession(session))?.elo).toBe(1000);
    expect((await s.login('danilo', 'passwordsegreta')).account.username).toBe('Danilo');
    await expect(s.login('Danilo', 'sbagliata')).rejects.toThrow('sbagliati');
    await expect(s.register('DANILO', 'altrapassword')).rejects.toThrow('già in uso');
    const dump = JSON.stringify([...data]);
    expect(dump).not.toContain('passwordsegreta');
    expect(dump).not.toContain(session);
    await s.logout(session);
    expect(await s.bySession(session)).toBeNull();
  });

  it('due registrazioni simultanee dello stesso nome: ne passa una', async () => {
    const s = new AccountService(memoryStore().store);
    const r = await Promise.allSettled([s.register('Anna', 'password1'), s.register('anna', 'password2')]);
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('blocca dopo 5 errori e sblocca dopo un minuto', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const s = new AccountService(memoryStore().store);
    await s.register('Anna', 'password1');
    for (let i = 0; i < 5; i++) await expect(s.login('Anna', 'errata')).rejects.toThrow('sbagliati');
    await expect(s.login('Anna', 'password1')).rejects.toThrow('Troppi tentativi');
    vi.setSystemTime(Date.now() + 61_000);
    await s.login('Anna', 'password1');
  });

  it('cambio e reset della password chiudono le vecchie sessioni', async () => {
    const s = new AccountService(memoryStore().store);
    const { session } = await s.register('Anna', 'password1');
    const changed = await s.changePassword(session, 'password1', 'password2');
    expect(await s.bySession(session)).toBeNull();
    expect(await s.bySession(changed.session)).not.toBeNull();
    const reset = await s.resetPassword('anna');
    expect(await s.bySession(changed.session)).toBeNull();
    await s.login('Anna', reset.password);
  });

  it('il reset via HTTP richiede il segreto', async () => {
    const s = new AccountService(memoryStore().store);
    await s.register('Anna', 'password1');
    const call = (bearer: string, secret?: string) =>
      handleAccountRequest(
        s,
        new Request('http://x/api/admin/reset-password', {
          method: 'POST',
          headers: { authorization: `Bearer ${bearer}` },
          body: '{"username":"Anna"}',
        }),
        secret,
      ).then((r) => r.status);
    expect(await call('')).toBe(403);
    expect(await call('no', 'segreto')).toBe(403);
    expect(await call('segreto', 'segreto')).toBe(200);
  });

  it('una partita conta una volta sola', async () => {
    const s = new AccountService(memoryStore().store);
    for (const n of ['Anna', 'Bruno', 'Carla']) await s.register(n, 'password1');
    const first = await s.rateGame('g1', [['Bruno'], ['Anna', 'Carla']]);
    expect(await s.rateGame('g1', [['Anna'], ['Bruno'], ['Carla']])).toEqual(first);
    const board = await s.leaderboard();
    expect(board[0]).toMatchObject({ username: 'Bruno', games: 1, wins: 1 });
    expect(board[0].elo).toBeGreaterThan(1000);
    expect(board[1].elo).toBe(board[2].elo);
    expect(first.find((c) => c.username === 'Bruno')).toMatchObject({ place: 1, before: 1000, after: board[0].elo });
  });

  it('ricalcola tutto: una partita nuova cambia anche il punteggio di chi non c’era', async () => {
    const s = new AccountService(memoryStore().store);
    for (const n of ['Anna', 'Bruno', 'Carla', 'Dario']) await s.register(n, 'password1');
    await s.rateGame('g1', [['Anna'], ['Bruno'], ['Carla']]);
    const annaBefore = (await s.leaderboard()).find((a) => a.username === 'Anna')!.elo;
    // Bruno, battuto da Anna, ora vince contro Dario e Carla: la vittoria di Anna vale di più.
    for (let i = 0; i < 5; i++) await s.rateGame(`b${i}`, [['Bruno'], ['Carla', 'Dario']]);
    expect((await s.leaderboard()).find((a) => a.username === 'Anna')!.elo).toBeGreaterThan(annaBefore);
  });

  it('i punteggi del vecchio Elo vengono ricalcolati dallo storico', async () => {
    const { data, store } = memoryStore();
    const s = new AccountService(store);
    for (const n of ['Anna', 'Bruno', 'Carla']) await s.register(n, 'password1');
    await s.rateGame('g1', [['Anna'], ['Bruno'], ['Carla']]);
    const correct = await s.leaderboard();
    // Simula i dati di prima: Elo incrementale e nessuna versione del calcolo.
    data.delete('meta:ratingModel');
    data.set('account:anna', { ...(data.get('account:anna') as object), elo: 1024, sd: undefined });
    expect(await s.leaderboard()).toEqual(correct);
  });
});

describe('storico per account', async () => {
  const { recordsOfAccount, bearerToken, newRecord } = await import('../src/records');
  it('mostra solo le partite in cui c’era l’account', () => {
    const a = newRecord('multiplayer', [{ name: 'A', kind: 'human', account: 'anna' }, { name: 'B', kind: 'human' }]);
    const b = newRecord('multiplayer', [{ name: 'Anna', kind: 'human' }, { name: 'C', kind: 'human', account: 'carla' }]);
    expect(recordsOfAccount([a, b], 'anna')).toEqual([a]);
    expect(recordsOfAccount([a, b], 'nessuno')).toEqual([]);
    expect(bearerToken('Bearer abc')).toBe('abc');
    expect(bearerToken(null)).toBe('');
  });
});
