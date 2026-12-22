import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EloChange } from '../src/accounts';
import type { ClientMessage, ServerMessage } from '../src/protocol';
import { ROOM_TIMING, RoomConnection, RoomCore, RoomHost, handleRoomMessage, newRoomData, validSettings } from '../src/room';
import { legalMoves } from '../src/rules';

const account = (username: string) => ({ username, elo: 1000, sd: 120, games: 0, wins: 0 });

/** Stanza classificata con timer simulati; `failRating` fa fallire la registrazione dell'Elo. */
function rankedRoom(names: string[]) {
  const sent: { token: string; msg: ServerMessage }[] = [];
  const rated: string[][][] = [];
  const opts = { failRating: false };
  let timer: ReturnType<typeof setTimeout> | null = null;
  const host: RoomHost = {
    send: (token, msg) => void sent.push({ token, msg }),
    isConnected: () => true,
    schedule: (ms) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => core.onTimer(), ms);
    },
    saveRecord: () => undefined,
    rateGame: (_id, ranking, done) => {
      rated.push(ranking);
      if (!opts.failRating) done(ranking.flat().map((username): EloChange => ({ username, place: 1, before: 0, after: 0 })));
    },
  };
  const settings = validSettings({ numPlayers: 6, hints: true, ranked: true, botLevel: 'facile' });
  const core: RoomCore = new RoomCore(newRoomData('TEST', settings), host);
  const tokens = names.map((n) => core.addPlayer('x', account(n)));
  return { core, tokens, sent, rated, opts };
}

beforeEach(() => {
  vi.useFakeTimers();
  // Bot e pause immediati: conta solo l'ordine degli eventi.
  Object.assign(ROOM_TIMING, { botDelayMs: 1, trickPauseMs: 0 });
});
afterEach(() => vi.useRealTimers());

describe('stanza classificata', () => {
  it('vuole account distinti, almeno 3 persone, niente bot né suggerimenti', () => {
    const { core, tokens } = rankedRoom(['Anna', 'Bruno']);
    expect(core.data.settings.hints).toBe(false);
    expect(() => core.addPlayer('Ospite')).toThrow('account');
    expect(() => core.addPlayer('x', account('Anna'))).toThrow('già nella stanza');
    expect(() => core.start(tokens[0])).toThrow('almeno 3');
    core.addPlayer('x', account('Carla'));
    core.start(tokens[0]);
    expect(core.data.state!.numPlayers).toBe(3);
    expect(core.data.seats.some((s) => s.bot)).toBe(false);
  });

  it('gioca fino in fondo e la classifica segue le eliminazioni', () => {
    for (let game = 0; game < 20; game++) {
      const names = ['Anna', 'Bruno', 'Carla', 'Dario'];
      const { core, tokens, rated } = rankedRoom(names);
      core.start(tokens[0]);
      const s = core.data.state!;
      const outRound = new Map<string, number>();
      while (s.phase !== 'gameOver') {
        if (s.phase === 'roundOver') core.nextRound(tokens[0]);
        const moves = legalMoves(s);
        core.move(tokens[s.toMove], moves[Math.floor(Math.random() * moves.length)]);
        names.forEach((n, p) => !s.alive[p] && !outRound.has(n) && outRound.set(n, s.roundIndex));
      }
      expect(rated).toHaveLength(1);
      expect(rated[0].flat().sort()).toEqual(names);
      expect(rated[0][0]).toEqual([names[s.winner!]]);
      const rounds = rated[0].slice(1).map((g) => {
        expect(new Set(g.map((n) => outRound.get(n))).size).toBe(1);
        return outRound.get(g[0])!;
      });
      expect(rounds).toEqual([...new Set(rounds)].sort((a, b) => b - a));
      expect(core.data.elo).toHaveLength(4);
    }
  });

  it('chi esce non è eliminato: il bot tiene il posto e si rientra con l’account', () => {
    const { core, tokens, rated } = rankedRoom(['Anna', 'Bruno', 'Carla']);
    core.start(tokens[0]);
    const s = core.data.state!;
    const p = s.toMove;
    const name = ['Anna', 'Bruno', 'Carla'][p];
    const msgs: ServerMessage[] = [];
    const conn: RoomConnection = { token: tokens[p], send: (m) => void msgs.push(m) };
    const send = (m: ClientMessage) => handleRoomMessage(core, () => core, conn, m);

    send({ t: 'leave' });
    expect(conn.token).toBeNull();
    expect(core.data.hostToken).not.toBe(tokens[p]);
    vi.advanceTimersByTime(5);
    expect(s.declarations[p]).not.toBeNull(); // ha giocato il bot
    expect(rated).toHaveLength(0);

    conn.account = account('Estraneo');
    expect(() => send({ t: 'join', name: '' })).toThrow('già iniziata');
    conn.account = account(name);
    send({ t: 'join', name: '' });
    expect(msgs.at(-1)).toMatchObject({ t: 'joined', seat: p, token: tokens[p] });
    expect(core.data.seats[p].away).toBe(false);
  });

  it('se il tempo scade gioca il bot; chi torna riprende con il tempo pieno', () => {
    const { core, tokens } = rankedRoom(['Anna', 'Bruno', 'Carla']);
    core.start(tokens[0]);
    const s = core.data.state!;
    const first = s.toMove;
    vi.advanceTimersByTime(ROOM_TIMING.turnMs - 1000);
    expect(s.toMove).toBe(first);
    vi.advanceTimersByTime(1001);
    expect(s.declarations[first]).not.toBeNull();
    expect(core.data.seats[first].away).toBe(true);
    core.resume(tokens[first]);
    expect(core.data.seats[first].away).toBe(false);
    while (s.toMove !== first) core.move(tokens[s.toMove], legalMoves(s)[0]);
    expect(core.data.deadline).toBe(Date.now() + ROOM_TIMING.turnMs);
  });

  it('se tutti spariscono la partita finisce da sola', () => {
    const { core, tokens, rated } = rankedRoom(['Anna', 'Bruno', 'Carla']);
    core.start(tokens[0]);
    vi.advanceTimersByTime(3 * 60 * 60_000);
    expect(core.data.state!.phase).toBe('gameOver');
    expect(rated).toHaveLength(1);
  });

  it('se la registrazione dell’Elo fallisce, si riprova', () => {
    const { core, tokens, rated, opts } = rankedRoom(['Anna', 'Bruno', 'Carla']);
    opts.failRating = true;
    core.start(tokens[0]);
    tokens.forEach((t) => core.leave(t));
    vi.advanceTimersByTime(3 * 60 * 60_000);
    expect(core.data.elo ?? null).toBeNull();
    opts.failRating = false;
    core.rateIfNeeded();
    expect(core.data.elo).toHaveLength(3);
    expect(rated[1]).toEqual(rated[0]);
  });
});

describe('storico delle partite normali', () => {
  it("lega all'account chi ha fatto l'accesso e manda il registro solo a partita finita", () => {
    const sent: { token: string; msg: ServerMessage }[] = [];
    const host: RoomHost = {
      send: (token, msg) => void sent.push({ token, msg }),
      isConnected: () => true,
      schedule: () => undefined,
      saveRecord: () => undefined,
      rateGame: () => undefined,
    };
    const settings = validSettings({ numPlayers: 3, hints: true, ranked: false, botLevel: 'facile' });
    const core = new RoomCore(newRoomData('PROV', settings), host);
    const tokens = [core.addPlayer('Anna', account('anna')), core.addPlayer('Ospite'), core.addPlayer('Bruno', account('bruno'))];
    core.broadcast();
    const lobby = sent.filter((m) => m.msg.t === 'lobby').at(-1)!.msg;
    expect(lobby.t === 'lobby' && lobby.players.every((p) => p.elo === undefined)).toBe(true);

    core.start(tokens[0]);
    expect(core.data.record!.players.map((p) => p.account)).toEqual(['anna', undefined, 'bruno']);
    expect(core.data.record!.players.map((p) => p.name)).toEqual(['Anna', 'Ospite', 'Bruno']);

    const s = core.data.state!;
    while (s.phase !== 'gameOver') {
      const games = sent.filter((m) => m.msg.t === 'game');
      expect(games.every((m) => m.msg.t === 'game' && m.msg.record === undefined)).toBe(true);
      sent.length = 0;
      if (s.phase === 'roundOver') core.nextRound(tokens[0]);
      const moves = legalMoves(s);
      core.move(tokens[s.toMove], moves[Math.floor(Math.random() * moves.length)]);
    }
    const last = sent.filter((m) => m.msg.t === 'game');
    expect(last).toHaveLength(3);
    for (const m of last) expect(m.msg.t === 'game' && m.msg.record?.winner).toBe(s.winner);
  });
});

describe('host che se ne va in una partita normale', () => {
  /** Partita a 3 (Anna host, Bruno, un bot) portata a fine round. */
  function roundOverRoom() {
    const online = new Set<string>();
    const host: RoomHost = {
      send: () => undefined,
      isConnected: (t) => online.has(t),
      schedule: () => undefined,
      saveRecord: () => undefined,
      rateGame: () => undefined,
    };
    const settings = validSettings({ numPlayers: 3, hints: false, ranked: false, botLevel: 'facile' });
    const core = new RoomCore(newRoomData('HOST', settings), host);
    const [anna, bruno] = [core.addPlayer('Anna'), core.addPlayer('Bruno')];
    online.add(anna).add(bruno);
    core.start(anna);
    const s = core.data.state!;
    while (s.phase !== 'roundOver') {
      if (core.data.seats[s.toMove].bot) core.onTimer();
      else core.move(core.data.seats[s.toMove].token, legalMoves(s)[0]);
    }
    const rejoin = (token: string) => {
      online.add(token);
      handleRoomMessage(core, () => core, { token: null, send: () => undefined }, { t: 'rejoin', token });
    };
    const drop = (token: string) => {
      online.delete(token);
      core.disconnected(token);
    };
    return { core, s, anna, bruno, online, rejoin, drop };
  }

  it("se l'host esce mentre l'altro è scollegato, chi rientra può avviare il round", () => {
    const { core, s, anna, bruno, online, rejoin, drop } = roundOverRoom();
    drop(bruno);
    online.delete(anna);
    core.leave(anna);
    rejoin(bruno);
    core.nextRound(bruno);
    expect(s.phase).not.toBe('roundOver');
  });

  it('una stanza già rimasta senza host si sblocca al rientro', () => {
    const { core, anna, bruno, online, rejoin, drop } = roundOverRoom();
    drop(bruno);
    online.delete(anna);
    core.leave(anna);
    core.data.hostToken = ''; // come la lasciava la versione precedente
    rejoin(bruno);
    expect(core.data.hostToken).toBe(bruno);
  });

  it("se l'host perde la connessione il ruolo passa a chi è rimasto", () => {
    const { core, s, anna, bruno, drop } = roundOverRoom();
    drop(anna);
    core.nextRound(bruno);
    expect(s.phase).not.toBe('roundOver');
  });
});
