import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountService, AccountStore, handleAccountRequest } from '../src/accounts';
import { eloDeltas, placesFromRanking } from '../src/elo';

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

const veterans = (places: number[], elos: number[] = []) =>
  places.map((place, i) => ({ elo: elos[i] ?? 1000, games: 50, place }));

afterEach(() => vi.useRealTimers());

describe('elo', () => {
  it('a pari punteggio dà le variazioni previste', () => {
    expect(eloDeltas(veterans([1, 2, 3]))).toEqual([12, 0, -12]);
    expect(eloDeltas(veterans([1, 2, 3, 4]))).toEqual([16, 5, -5, -16]);
    expect(eloDeltas(veterans([1, 2, 3, 4, 5, 6]))).toEqual([24, 14, 5, -5, -14, -24]);
  });

  it('pari merito, sorprese e partite provvisorie', () => {
    expect(eloDeltas(veterans([1, 2, 2]))).toEqual([12, -6, -6]);
    const upset = eloDeltas(veterans([1, 2, 3], [900, 1100, 1000]))[0];
    const expected = eloDeltas(veterans([1, 2, 3], [1100, 900, 1000]))[0];
    expect(upset).toBeGreaterThan(expected);
    expect(eloDeltas([{ elo: 1000, games: 0, place: 1 }, ...veterans([2, 3])])[0]).toBe(24);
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
    expect(board[0]).toEqual({ username: 'Bruno', elo: 1024, games: 1, wins: 1 });
    expect(board.map((a) => a.elo)).toEqual([1024, 988, 988]);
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
