/**
 * Account dei giocatori (nome utente + password), sessioni e punteggio Elo.
 *
 * Indipendente da dove gira: chi la ospita fornisce un AccountStore (file sul
 * PC, storage del Durable Object su Cloudflare). Della password si salva solo
 * l'hash con sale (PBKDF2), delle sessioni solo l'hash del token.
 */

import { PlacedGame, PRIOR_SD, START_ELO, computeRatings, placesFromRanking } from './elo';

export interface AccountStore {
  get<T>(key: string): Promise<T | undefined>;
  /** Scrive tutte le voci insieme (o tutte o nessuna). */
  putAll(entries: Record<string, unknown>): Promise<void>;
  delete(key: string): Promise<void>;
  list<T>(prefix: string): Promise<T[]>;
}

/** Dati visibili a tutti. */
export interface PublicAccount {
  username: string;
  elo: number;
  /** Incertezza del punteggio (vedi elo.ts). */
  sd: number;
  games: number;
  wins: number;
}

export interface EloChange {
  username: string;
  place: number;
  before: number;
  after: number;
}

interface StoredAccount extends PublicAccount {
  salt: string;
  hash: string;
  iterations: number;
  /** Cambia con la password: le sessioni precedenti non valgono più. */
  authVersion: number;
  createdAt: string;
}

interface StoredSession {
  account: string;
  authVersion: number;
  expiresAt: number;
}

interface LoginFailures {
  count: number;
  blockedUntil: number;
}

/** 100.000 è il massimo accettato da Cloudflare Workers. */
const PBKDF2_ITERATIONS = 100_000;
const SESSION_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const BLOCK_MS = 60_000;

export class AccountError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function sha256(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

async function hashPassword(password: string, salt: string, iterations: number): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations },
    key,
    256,
  );
  return toHex(new Uint8Array(bits));
}

function sameHash(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const accountKey = (username: string) => `account:${username.toLowerCase()}`;
const failuresKey = (username: string) => `failures:${username.toLowerCase()}`;

const toPublic = ({ username, elo, sd, games, wins }: StoredAccount): PublicAccount => ({
  username,
  elo,
  sd: sd ?? PRIOR_SD,
  games,
  wins,
});

/** Versione del calcolo dei punteggi: se cambia, tutto si ricalcola dallo storico. */
const RATING_MODEL = 'storico-1';

function checkUsername(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!/^[A-Za-z0-9_-]{3,16}$/.test(name)) {
    throw new AccountError('Nome utente: da 3 a 16 caratteri, solo lettere, numeri, _ e -');
  }
  return name;
}

function checkPassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    throw new AccountError('Password: da 8 a 128 caratteri');
  }
  return value;
}

export class AccountService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private store: AccountStore) {}

  /** Le modifiche avvengono una alla volta: niente doppioni né Elo persi. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  register(usernameIn: unknown, passwordIn: unknown): Promise<{ session: string; account: PublicAccount }> {
    return this.exclusive(async () => {
      const username = checkUsername(usernameIn);
      const password = checkPassword(passwordIn);
      if (await this.store.get(accountKey(username))) throw new AccountError('Nome utente già in uso', 409);
      const account: StoredAccount = {
        username,
        elo: START_ELO,
        sd: PRIOR_SD,
        games: 0,
        wins: 0,
        ...(await this.newCredentials(password)),
        authVersion: 1,
        createdAt: new Date().toISOString(),
      };
      await this.store.putAll({ [accountKey(username)]: account });
      return { session: await this.openSession(account), account: toPublic(account) };
    });
  }

  login(usernameIn: unknown, passwordIn: unknown): Promise<{ session: string; account: PublicAccount }> {
    return this.exclusive(async () => {
      const account = await this.verify(usernameIn, passwordIn);
      return { session: await this.openSession(account), account: toPublic(account) };
    });
  }

  /** Account della sessione, o null se non è valida. */
  async bySession(session: unknown): Promise<PublicAccount | null> {
    if (typeof session !== 'string' || !session || session.length > 200) return null;
    const s = await this.store.get<StoredSession>(`session:${await sha256(session)}`);
    if (!s || s.expiresAt < Date.now()) return null;
    const account = await this.store.get<StoredAccount>(accountKey(s.account));
    return account && account.authVersion === s.authVersion ? toPublic(account) : null;
  }

  async logout(session: unknown): Promise<void> {
    if (typeof session === 'string') await this.store.delete(`session:${await sha256(session)}`);
  }

  /** Cambia la password e chiude tutte le altre sessioni. */
  changePassword(session: unknown, oldPassword: unknown, newPassword: unknown): Promise<{ session: string }> {
    return this.exclusive(async () => {
      const me = await this.bySession(session);
      if (!me) throw new AccountError('Accesso scaduto: entra di nuovo', 401);
      const password = checkPassword(newPassword);
      const account = await this.verify(me.username, oldPassword);
      return { session: await this.openSession(await this.setPassword(account, password)) };
    });
  }

  /** Per l'amministratore: imposta una password provvisoria e la restituisce. */
  resetPassword(usernameIn: unknown): Promise<{ username: string; password: string }> {
    return this.exclusive(async () => {
      const username = checkUsername(usernameIn);
      const account = await this.store.get<StoredAccount>(accountKey(username));
      if (!account) throw new AccountError('Utente inesistente', 404);
      const password = randomHex(6);
      await this.setPassword(account, password);
      await this.store.delete(failuresKey(username));
      return { username: account.username, password };
    });
  }

  async leaderboard(): Promise<PublicAccount[]> {
    if ((await this.store.get<string>('meta:ratingModel')) !== RATING_MODEL) {
      await this.exclusive(() => this.recompute());
    }
    const all = await this.store.list<StoredAccount>('account:');
    return all
      .filter((a) => a.games > 0)
      .map(toPublic)
      .sort((a, b) => b.elo - a.elo || b.wins - a.wins || a.username.localeCompare(b.username));
  }

  /**
   * Registra una partita classificata. `ranking`: nomi utente in ordine di
   * arrivo, con i pari merito nello stesso gruppo. Ripetere la chiamata per la
   * stessa partita non cambia nulla e restituisce lo stesso risultato.
   */
  rateGame(gameId: string, ranking: string[][]): Promise<EloChange[]> {
    return this.exclusive(async () => {
      const done = await this.store.get<EloChange[]>(`rated:${gameId}`);
      if (done) return done;
      const places = placesFromRanking(ranking);
      for (const username of places.keys()) {
        if (!(await this.store.get(accountKey(username)))) throw new AccountError(`Utente inesistente: ${username}`, 404);
      }
      const before = computeRatings(await this.rankedGames());
      const changes = [...places].map(
        ([username, place]): EloChange => ({
          username,
          place,
          before: before.get(username)?.rating ?? START_ELO,
          after: 0,
        }),
      );
      // Prima si salva la partita, poi si ricalcolano tutti i punteggi.
      const after = await this.recompute({ [`rated:${gameId}`]: changes });
      for (const c of changes) c.after = after.get(c.username)?.rating ?? c.before;
      await this.store.putAll({ [`rated:${gameId}`]: changes });
      return changes;
    });
  }

  /** Partite classificate registrate (`rated:<id>`), come piazzamenti. */
  private async rankedGames(): Promise<PlacedGame[]> {
    const all = await this.store.list<EloChange[]>('rated:');
    return all.map((changes) => changes.map((c) => ({ id: c.username, place: c.place })));
  }

  /**
   * Ricalcola i punteggi di tutti gli account da tutte le partite classificate,
   * scrivendo insieme `entries` (es. la partita nuova). Da chiamare dentro exclusive().
   */
  private async recompute(entries: Record<string, unknown> = {}) {
    if (Object.keys(entries).length > 0) await this.store.putAll(entries);
    const ratings = computeRatings(await this.rankedGames());
    const updates: Record<string, unknown> = { 'meta:ratingModel': RATING_MODEL };
    for (const a of await this.store.list<StoredAccount>('account:')) {
      const r = ratings.get(a.username);
      const next: StoredAccount = {
        ...a,
        elo: r?.rating ?? START_ELO,
        sd: r?.sd ?? PRIOR_SD,
        games: r?.games ?? 0,
        wins: r?.wins ?? 0,
      };
      if (next.elo !== a.elo || next.sd !== a.sd || next.games !== a.games || next.wins !== a.wins) {
        updates[accountKey(a.username)] = next;
      }
    }
    await this.store.putAll(updates);
    return ratings;
  }

  private async newCredentials(password: string) {
    const salt = randomHex(16);
    return { salt, hash: await hashPassword(password, salt, PBKDF2_ITERATIONS), iterations: PBKDF2_ITERATIONS };
  }

  private async setPassword(account: StoredAccount, password: string): Promise<StoredAccount> {
    const updated = {
      ...account,
      ...(await this.newCredentials(password)),
      authVersion: account.authVersion + 1,
    };
    await this.store.putAll({ [accountKey(account.username)]: updated });
    return updated;
  }

  private async openSession(account: StoredAccount): Promise<string> {
    const session = randomHex(32);
    await this.store.putAll({
      [`session:${await sha256(session)}`]: {
        account: account.username,
        authVersion: account.authVersion,
        expiresAt: Date.now() + SESSION_MS,
      } satisfies StoredSession,
    });
    return session;
  }

  private async verify(usernameIn: unknown, password: unknown): Promise<StoredAccount> {
    const username = typeof usernameIn === 'string' ? usernameIn.trim().slice(0, 64) : '';
    const wrong = () => new AccountError('Nome utente o password sbagliati', 401);
    const account = username ? await this.store.get<StoredAccount>(accountKey(username)) : undefined;
    if (!account || typeof password !== 'string' || password.length > 128) throw wrong();

    const fKey = failuresKey(username);
    const failures = await this.store.get<LoginFailures>(fKey);
    if (failures && failures.blockedUntil > Date.now()) {
      throw new AccountError('Troppi tentativi: riprova tra un minuto', 429);
    }
    if (!sameHash(await hashPassword(password, account.salt, account.iterations), account.hash)) {
      const count = (failures?.count ?? 0) + 1;
      const block = count >= MAX_FAILURES;
      await this.store.putAll({
        [fKey]: { count: block ? 0 : count, blockedUntil: block ? Date.now() + BLOCK_MS : 0 } satisfies LoginFailures,
      });
      throw wrong();
    }
    if (failures) await this.store.delete(fKey);
    return account;
  }
}

/** Percorsi HTTP gestiti da handleAccountRequest. */
export const ACCOUNT_PATHS = new Set([
  '/api/register',
  '/api/login',
  '/api/logout',
  '/api/me',
  '/api/password',
  '/api/leaderboard',
  '/api/admin/reset-password',
]);

/** API degli account, uguale sul server del PC e su Cloudflare. */
export async function handleAccountRequest(
  service: AccountService,
  request: Request,
  adminSecret?: string,
): Promise<Response> {
  const reply = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  try {
    const path = new URL(request.url).pathname;
    const bearer = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');

    if (request.method === 'GET') {
      if (path === '/api/leaderboard') return reply(await service.leaderboard());
      if (path === '/api/me') {
        const me = await service.bySession(bearer);
        if (!me) throw new AccountError('Accesso scaduto: entra di nuovo', 401);
        return reply(me);
      }
    }
    if (request.method !== 'POST') throw new AccountError('Metodo non valido', 405);

    const text = await request.text();
    if (text.length > 4096) throw new AccountError('Richiesta troppo grande', 413);
    let body: Record<string, unknown>;
    try {
      body = (JSON.parse(text || '{}') ?? {}) as Record<string, unknown>;
    } catch {
      throw new AccountError('Richiesta non valida');
    }
    switch (path) {
      case '/api/register':
        return reply(await service.register(body.username, body.password));
      case '/api/login':
        return reply(await service.login(body.username, body.password));
      case '/api/logout':
        await service.logout(bearer);
        return reply({});
      case '/api/password':
        return reply(await service.changePassword(bearer, body.oldPassword, body.newPassword));
      case '/api/admin/reset-password':
        // Senza segreto configurato la funzione è spenta.
        if (!adminSecret || !sameHash(await sha256(bearer), await sha256(adminSecret))) {
          throw new AccountError('Non autorizzato', 403);
        }
        return reply(await service.resetPassword(body.username));
    }
    throw new AccountError('Non trovato', 404);
  } catch (e) {
    if (e instanceof AccountError) return reply({ error: e.message }, e.status);
    console.error('Errore account:', e);
    return reply({ error: 'Errore del server' }, 500);
  }
}
