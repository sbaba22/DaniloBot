/**
 * Campionati personalizzati, con partite giocate dal vivo e inserite a mano.
 *
 * Tra amici, senza controlli contro gli abusi: ogni partecipante può
 * aggiungere, correggere o cancellare partite e giocatori, e ogni partita
 * mostra chi l'ha inserita e chi l'ha modificata per ultimo. Solo chi ha
 * creato il campionato può eliminarlo.
 *
 * Tutti i partecipanti hanno un account (crearlo è semplice): si entra col
 * codice, oppure si viene aggiunti per nome utente. Si possono importare anche
 * le partite giocate nell'app. Queste partite contano solo nella classifica
 * del loro campionato.
 */

import type { AccountStore, PublicAccount } from './accounts';
import { AccountError } from './accounts';
import { PROVISIONAL_GAMES, computeRatings, sortRatings } from './elo';

export interface ChampMember {
  id: string;
  /** Nome mostrato: il nome utente. */
  name: string;
  account?: string;
}

export interface ChampGame {
  id: string;
  /** Giorno in cui si è giocato (AAAA-MM-GG). */
  playedAt: string;
  /** Piazzamenti (1 = primo; a pari merito lo stesso numero). */
  places: { member: string; place: number }[];
  note?: string;
  /** Id del registro, se la partita è stata giocata nell'app. */
  fromApp?: string;
  addedBy: string;
  addedAt: string;
  editedBy?: string;
  editedAt?: string;
}

export interface Championship {
  code: string;
  name: string;
  owner: string;
  createdAt: string;
  members: ChampMember[];
  games: ChampGame[];
  /** Concluso da chi l'ha creato: non si modifica più, a meno di riaprirlo. */
  closed?: { at: string; wonBy: string[] };
}

export interface ChampStanding {
  member: string;
  name: string;
  rating: number;
  sd: number;
  games: number;
  wins: number;
  provisional: boolean;
}

export interface ChampionshipView extends Championship {
  standings: ChampStanding[];
}

export interface ChampSummary {
  code: string;
  name: string;
  owner: string;
  members: number;
  games: number;
  /** Nomi utente dei vincitori, se è concluso (più di uno a pari punti). */
  wonBy?: string[];
}

/** Partita di una stanza creata dentro un campionato, da aggiungere quando finisce. */
export interface ChampRoomGame {
  code: string;
  /** Nome utente di chi ha creato la stanza. */
  by: string;
  recordId: string;
  startedAt: string;
  placings: { account: string; place: number }[];
}

export type ChampAction =
  | { action: 'join' }
  | { action: 'rename'; name: string }
  | { action: 'addMember'; username: string }
  | { action: 'removeMember'; member: string }
  | { action: 'addGame'; playedAt: string; places: { member: string; place: number }[]; note?: string }
  /** Partita giocata nell'app: chi non è ancora nel campionato viene aggiunto. */
  | { action: 'addAppGame'; recordId: string; playedAt: string; placings: { account: string; place: number }[] }
  | { action: 'editGame'; game: string; playedAt: string; places: { member: string; place: number }[]; note?: string }
  | { action: 'removeGame'; game: string }
  /** Conclude il campionato: vince il primo in classifica con abbastanza partite. Solo chi l'ha creato, come per riaprirlo. */
  | { action: 'finish' }
  | { action: 'reopen' }
  | { action: 'delete' };

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const champKey = (code: string) => `champ:${code}`;

function randomId(length: number, alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function cleanName(value: unknown, what: string): string {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 1 || name.length > 40) throw new AccountError(`${what}: da 1 a 40 caratteri`);
  return name;
}

function cleanDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new AccountError('Data non valida');
  }
  return value;
}

function cleanNote(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > 200) throw new AccountError('Nota: al massimo 200 caratteri');
  return value.trim() || undefined;
}

/** Controlla i piazzamenti e li riporta alla forma 1, 2, 2, 4… */
function cleanPlaces(c: Championship, value: unknown): ChampGame['places'] {
  if (!Array.isArray(value)) throw new AccountError('Piazzamenti mancanti');
  const seen = new Set<string>();
  const list = value.map((p: unknown) => {
    const { member, place } = (p ?? {}) as { member?: unknown; place?: unknown };
    if (typeof member !== 'string' || !c.members.some((m) => m.id === member)) {
      throw new AccountError('Giocatore sconosciuto');
    }
    if (seen.has(member)) throw new AccountError('Un giocatore compare due volte');
    seen.add(member);
    if (typeof place !== 'number' || !Number.isInteger(place) || place < 1 || place > 50) {
      throw new AccountError('Piazzamento non valido');
    }
    return { member, place };
  });
  if (list.length < 2) throw new AccountError('Servono almeno 2 giocatori');
  if (list.length > 12) throw new AccountError('Al massimo 12 giocatori per partita');
  list.sort((a, b) => a.place - b.place);
  // Piazzamenti "olimpici": chi segue un gruppo di pari merito salta i posti.
  let prev = -1;
  let shown = 0;
  return list.map((p, i) => {
    if (p.place !== prev) shown = i + 1;
    prev = p.place;
    return { member: p.member, place: shown };
  });
}

export function standings(c: Championship): ChampStanding[] {
  const ratings = computeRatings(
    c.games.map((g) => g.places.map((p) => ({ id: p.member, place: p.place }))),
    c.members.map((m) => m.id),
  );
  return sortRatings([...ratings.values()]).map((r) => ({
    member: r.id,
    name: c.members.find((m) => m.id === r.id)?.name ?? '?',
    rating: r.rating,
    sd: r.sd,
    games: r.games,
    wins: r.wins,
    provisional: r.games < PROVISIONAL_GAMES,
  }));
}

/** Partite che deve aver giocato chi vince un campionato. */
export const WINNER_MIN_GAMES = 10;

/** Chi vincerebbe concludendo ora: il primo in classifica tra chi ha giocato abbastanza (più di uno a pari punti). */
export function champLeaders(ranking: ChampStanding[]): ChampStanding[] {
  const eligible = ranking.filter((s) => s.games >= WINNER_MIN_GAMES);
  return eligible.filter((s) => s.rating === eligible[0].rating);
}

export class ChampionshipService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private store: AccountStore) {}

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async mine(me: PublicAccount): Promise<ChampSummary[]> {
    const all = await this.store.list<Championship>('champ:');
    return all
      .filter((c) => c.members.some((m) => m.account === me.username))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((c) => ({
        code: c.code,
        name: c.name,
        owner: c.owner,
        members: c.members.length,
        games: c.games.length,
        ...(c.closed && { wonBy: c.closed.wonBy }),
      }));
  }

  create(me: PublicAccount, nameIn: unknown): Promise<ChampionshipView> {
    return this.exclusive(async () => {
      const name = cleanName(nameIn, 'Nome del campionato');
      let code = '';
      do code = randomId(6, CODE_LETTERS);
      while (await this.store.get(champKey(code)));
      const c: Championship = {
        code,
        name,
        owner: me.username,
        createdAt: new Date().toISOString(),
        members: [{ id: randomId(8), name: me.username, account: me.username }],
        games: [],
      };
      await this.store.putAll({ [champKey(code)]: c });
      return view(c);
    });
  }

  /** Chiunque abbia il codice (e un account) può vedere il campionato ed entrarci. */
  async get(codeIn: unknown): Promise<ChampionshipView> {
    return view(await this.load(codeIn));
  }

  act(me: Pick<PublicAccount, 'username'>, codeIn: unknown, body: Record<string, unknown>): Promise<ChampionshipView | null> {
    return this.exclusive(async () => {
      const c = await this.load(codeIn);
      const a = body as ChampAction;
      const isMember = c.members.some((m) => m.account === me.username);
      if (a.action !== 'join' && !isMember) throw new AccountError('Entra nel campionato per modificarlo', 403);
      if (c.closed && a.action !== 'reopen' && a.action !== 'delete') {
        throw new AccountError('Il campionato è concluso: per modificarlo va riaperto');
      }
      const now = new Date().toISOString();
      const member = (id: unknown) => {
        const m = c.members.find((x) => x.id === id);
        if (!m) throw new AccountError('Giocatore sconosciuto', 404);
        return m;
      };
      const game = (id: unknown) => {
        const g = c.games.find((x) => x.id === id);
        if (!g) throw new AccountError('Partita non trovata', 404);
        return g;
      };

      switch (a.action) {
        case 'join': {
          if (!isMember) c.members.push({ id: randomId(8), name: me.username, account: me.username });
          break;
        }
        case 'rename':
          c.name = cleanName(a.name, 'Nome del campionato');
          break;
        case 'addMember': {
          const username = await this.username(a.username);
          if (c.members.some((m) => m.account === username)) throw new AccountError(`${username} è già nel campionato`);
          addAccount(c, username);
          break;
        }
        case 'removeMember': {
          const m = member(a.member);
          if (c.games.some((g) => g.places.some((p) => p.member === m.id))) {
            throw new AccountError('Ha già delle partite: cancella o correggi prima quelle');
          }
          if (m.account === c.owner) throw new AccountError('Chi ha creato il campionato non si può togliere');
          c.members = c.members.filter((x) => x.id !== m.id);
          break;
        }
        case 'addGame': {
          if (c.games.length >= 2000) throw new AccountError('Troppe partite');
          c.games.push({
            id: randomId(8),
            playedAt: cleanDate(a.playedAt),
            places: cleanPlaces(c, a.places),
            ...(cleanNote(a.note) && { note: cleanNote(a.note) }),
            addedBy: me.username,
            addedAt: now,
          });
          break;
        }
        case 'addAppGame': {
          if (typeof a.recordId !== 'string' || !a.recordId || a.recordId.length > 64) {
            throw new AccountError('Partita non valida');
          }
          if (c.games.some((g) => g.fromApp === a.recordId)) throw new AccountError('Questa partita è già nel campionato');
          if (!Array.isArray(a.placings)) throw new AccountError('Piazzamenti mancanti');
          const places: unknown[] = [];
          for (const p of a.placings) {
            const username = await this.username(p?.account);
            const m = c.members.find((x) => x.account === username) ?? addAccount(c, username);
            places.push({ member: m.id, place: p?.place });
          }
          c.games.push({
            id: randomId(8),
            playedAt: cleanDate(a.playedAt),
            places: cleanPlaces(c, places),
            fromApp: a.recordId,
            addedBy: me.username,
            addedAt: now,
          });
          break;
        }
        case 'editGame': {
          const g = game(a.game);
          g.playedAt = cleanDate(a.playedAt);
          g.places = cleanPlaces(c, a.places);
          const note = cleanNote(a.note);
          if (note) g.note = note;
          else delete g.note;
          g.editedBy = me.username;
          g.editedAt = now;
          break;
        }
        case 'removeGame': {
          const g = game(a.game);
          c.games = c.games.filter((x) => x.id !== g.id);
          break;
        }
        case 'finish': {
          if (c.owner !== me.username) throw new AccountError('Solo chi lo ha creato può concludere il campionato', 403);
          const best = champLeaders(standings(c)).map((s) => s.member);
          if (best.length === 0) {
            throw new AccountError(`Per vincere servono almeno ${WINNER_MIN_GAMES} partite: nessuno ci è ancora arrivato`);
          }
          const wonBy = c.members.flatMap((m) => (best.includes(m.id) && m.account ? [m.account] : []));
          c.closed = { at: now, wonBy };
          break;
        }
        case 'reopen':
          if (c.owner !== me.username) throw new AccountError('Solo chi lo ha creato può riaprire il campionato', 403);
          delete c.closed;
          break;
        case 'delete': {
          if (c.owner !== me.username) throw new AccountError('Solo chi lo ha creato può eliminare il campionato', 403);
          await this.store.delete(champKey(c.code));
          return null;
        }
        default:
          throw new AccountError('Azione sconosciuta');
      }
      c.games.sort((x, y) => y.playedAt.localeCompare(x.playedAt) || y.addedAt.localeCompare(x.addedAt));
      await this.store.putAll({ [champKey(c.code)]: c });
      return view(c);
    });
  }

  /** Aggiunge la partita di una stanza; ripeterlo per la stessa partita non cambia nulla. */
  async addRoomGame(g: ChampRoomGame): Promise<void> {
    const saved = async () => (await this.load(g.code)).games.some((x) => x.fromApp === g.recordId);
    if (await saved()) return;
    const me = { username: g.by };
    await this.act(me, g.code, { action: 'join' });
    // Il server va in UTC: il giorno è quello in Italia.
    const playedAt = new Date(g.startedAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
    try {
      await this.act(me, g.code, { action: 'addAppGame', recordId: g.recordId, playedAt, placings: g.placings });
    } catch (e) {
      if (!(await saved())) throw e; // aggiunta nel frattempo da un'altra richiesta
    }
  }

  /** Nome utente esistente, scritto come lo ha scelto il suo proprietario. */
  private async username(value: unknown): Promise<string> {
    const name = typeof value === 'string' ? value.trim() : '';
    const account = name && name.length <= 16 ? await this.store.get<PublicAccount>(`account:${name.toLowerCase()}`) : undefined;
    if (!account) throw new AccountError(`Nessun account con nome utente "${name}"`, 404);
    return account.username;
  }

  private async load(codeIn: unknown): Promise<Championship> {
    const code = typeof codeIn === 'string' ? codeIn.trim().toUpperCase() : '';
    const c = /^[A-Z0-9]{6}$/.test(code) ? await this.store.get<Championship>(champKey(code)) : undefined;
    if (!c) throw new AccountError('Campionato non trovato', 404);
    return c;
  }
}

function addAccount(c: Championship, username: string): ChampMember {
  if (c.members.length >= 60) throw new AccountError('Troppi giocatori');
  const m = { id: randomId(8), name: username, account: username };
  c.members.push(m);
  return m;
}

function view(c: Championship): ChampionshipView {
  return { ...c, standings: standings(c) };
}

export const CHAMPIONSHIPS_PATH = '/api/championships';

/**
 * API dei campionati (serve l'accesso):
 * - GET  /api/championships          i miei campionati
 * - POST /api/championships {name}   nuovo campionato
 * - GET  /api/championships/CODICE   campionato con classifica
 * - POST /api/championships/CODICE {action, ...}   modifica (vedi ChampAction)
 */
export async function handleChampionshipRequest(
  champs: ChampionshipService,
  accounts: { bySession(session: unknown): Promise<PublicAccount | null> },
  request: Request,
): Promise<Response> {
  const reply = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  try {
    const path = new URL(request.url).pathname;
    const code = path.slice(CHAMPIONSHIPS_PATH.length + 1);
    if (path !== CHAMPIONSHIPS_PATH && (!path.startsWith(`${CHAMPIONSHIPS_PATH}/`) || code.includes('/'))) {
      throw new AccountError('Non trovato', 404);
    }
    const bearer = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const me = await accounts.bySession(bearer);
    if (!me) throw new AccountError('Accedi al tuo account per usare i campionati', 401);

    if (request.method === 'GET') return reply(code ? await champs.get(code) : await champs.mine(me));
    if (request.method !== 'POST') throw new AccountError('Metodo non valido', 405);
    const text = await request.text();
    if (text.length > 8192) throw new AccountError('Richiesta troppo grande', 413);
    let body: Record<string, unknown>;
    try {
      body = (JSON.parse(text || '{}') ?? {}) as Record<string, unknown>;
    } catch {
      throw new AccountError('Richiesta non valida');
    }
    if (!code) return reply(await champs.create(me, body.name));
    return reply(await champs.act(me, code, body));
  } catch (e) {
    if (e instanceof AccountError) return reply({ error: e.message }, e.status);
    console.error('Errore campionati:', e);
    return reply({ error: 'Errore del server' }, 500);
  }
}

/** Percorsi gestiti da handleChampionshipRequest. */
export function isChampionshipsPath(path: string): boolean {
  return path === CHAMPIONSHIPS_PATH || path.startsWith(`${CHAMPIONSHIPS_PATH}/`);
}
