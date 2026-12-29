import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EloChange } from '../src/accounts';
import type { ChampRoomGame } from '../src/championships';
import type { ClientMessage, RoomSettings, ServerMessage } from '../src/protocol';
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
    saveToChampionship: () => undefined,
      announceRoom: () => undefined,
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
    expect(msgs.filter((m) => m.t === 'joined').at(-1)).toMatchObject({ seat: p, token: tokens[p] });
    expect(core.data.seats[p].away).toBe(false);
  });

  it('il registro segna per chi ha giocato un bot', () => {
    const { core, tokens } = rankedRoom(['Anna', 'Bruno', 'Carla']);
    core.start(tokens[0]);
    const s = core.data.state!;
    core.leave(tokens[1]);
    while (s.phase === 'declare' || s.phase === 'play') {
      if (s.toMove === 1) vi.advanceTimersByTime(10);
      else core.move(tokens[s.toMove], legalMoves(s)[0]);
    }
    expect(core.data.record!.rounds[0].substituted).toEqual([1]);
    expect(core.data.substituted).toEqual([]);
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
      saveToChampionship: () => undefined,
      announceRoom: () => undefined,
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
      saveToChampionship: () => undefined,
      announceRoom: () => undefined,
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

describe('gioca ancora', () => {
  type Out = { token: string; msg: ServerMessage };
  function room(extra: Partial<RoomSettings>, people: string[]) {
    const online = new Set<string>();
    const sent: Out[] = [];
    const saved: ChampRoomGame[] = [];
    const opts = { failChamp: false, failRating: false };
    const host: RoomHost = {
      send: (token, msg) => void sent.push({ token, msg }),
      isConnected: (t) => online.has(t),
      schedule: () => undefined,
      saveRecord: () => undefined,
      rateGame: (_id, ranking, done) => {
        if (!opts.failRating) done(ranking.flat().map((username) => ({ username, place: 1, before: 1000, after: 1010 })));
      },
      announceRoom: () => undefined,
      saveToChampionship: (g, done) => {
        saved.push(g);
        if (!opts.failChamp) done();
      },
    };
    const settings = validSettings({ numPlayers: 4, hints: false, botLevel: 'facile', ...extra });
    const core = new RoomCore(newRoomData('AGIN', settings), host);
    const tokens = people.map((n) => core.addPlayer(n, account(n)));
    tokens.forEach((t) => online.add(t));
    const finish = () => {
      const s = core.data.state!;
      while (s.phase !== 'gameOver') {
        if (s.phase === 'roundOver') core.nextRound(core.data.hostToken);
        else if (core.data.seats[s.toMove].bot || core.data.seats[s.toMove].away) core.onTimer();
        else core.move(core.data.seats[s.toMove].token, legalMoves(s)[0]);
      }
    };
    const say = (token: string, msg: ClientMessage) =>
      handleRoomMessage(core, () => core, { token, send: () => undefined }, msg);
    return { core, tokens, online, sent, saved, opts, finish, say };
  }
  const names = (core: RoomCore) => core.data.seats.map((s) => s.name);

  it('stessa stanza e impostazioni: chi conferma gioca, chi non risponde resta fuori', () => {
    const { core, tokens, sent, finish, say } = room({}, ['Anna', 'Bruno', 'Carla']);
    const [anna, bruno, carla] = tokens;
    core.start(anna);
    expect(() => say(bruno, { t: 'again' })).toThrow('non è finita');
    const first = core.data.record!.id;
    finish();
    say(bruno, { t: 'again' });
    expect(core.data.hostToken).toBe(bruno);
    expect(names(core)).toEqual(['Anna', 'Bruno', 'Carla']); // senza il bot
    const lobby = sent.filter((m) => m.token === anna).at(-1)!.msg;
    expect(lobby.t === 'lobby' && lobby.players.map((p) => !!p.waiting)).toEqual([true, false, true]);
    say(anna, { t: 'again' });
    expect(core.data.hostToken).toBe(bruno);
    core.start(bruno);
    expect(names(core)).toEqual(['Anna', 'Bruno', 'Bot 1', 'Bot 2']);
    expect(sent.filter((m) => m.token === carla).at(-1)!.msg).toMatchObject({ t: 'error' });
    expect(core.data.record!.id).not.toBe(first);
    finish();
    expect(core.data.record!.winner).not.toBeNull();
  });

  it('chi è uscito o scollegato non tiene il posto e può rientrare con il codice', () => {
    const { core, tokens, online, finish, say } = room({}, ['Anna', 'Bruno', 'Carla']);
    const [anna, bruno, carla] = tokens;
    core.start(anna);
    finish();
    say(anna, { t: 'leave' });
    online.delete(carla);
    say(bruno, { t: 'again' });
    expect(names(core)).toEqual(['Bruno']);
    core.addPlayer('Carla');
    expect(names(core)).toEqual(['Bruno', 'Carla']);
  });

  it("se se ne va chi l'ha chiesto, il prossimo che conferma diventa host", () => {
    const { core, tokens, finish, say } = room({}, ['Anna', 'Bruno']);
    core.start(tokens[0]);
    finish();
    say(tokens[0], { t: 'again' });
    say(tokens[0], { t: 'leave' });
    expect(core.data.hostToken).toBe('');
    say(tokens[1], { t: 'again' });
    expect(core.data.hostToken).toBe(tokens[1]);
  });

  it("classificata: si riparte solo con l'Elo registrato, e ogni partita conta", () => {
    const { core, tokens, opts, finish, say } = room({ ranked: true }, ['Anna', 'Bruno', 'Carla']);
    core.start(tokens[0]);
    opts.failRating = true;
    finish();
    expect(() => say(tokens[0], { t: 'again' })).toThrow('Elo');
    opts.failRating = false;
    say(tokens[0], { t: 'again' });
    expect(core.data.seats[0].account!.elo).toBe(1010);
    expect(() => core.start(tokens[0])).toThrow('almeno 3');
    say(tokens[1], { t: 'again' });
    say(tokens[2], { t: 'again' });
    core.start(tokens[0]);
    expect(core.data.elo).toBeNull();
    finish();
    expect(core.data.elo).toHaveLength(3);
  });

  it('campionato: servono gli account e ogni partita viene aggiunta una volta', () => {
    const championship = { code: 'ABC234', name: 'Natale' };
    const { core, tokens, saved, opts, finish, say } = room({ championship }, ['Anna', 'Bruno']);
    expect(() => core.addPlayer('Ospite')).toThrow('account');
    core.start(tokens[0]);
    opts.failChamp = true;
    finish();
    expect(core.data.champSaved ?? false).toBe(false);
    opts.failChamp = false;
    say(tokens[1], { t: 'again' }); // riprova prima di ripartire
    expect(saved).toHaveLength(2);
    expect(saved[1]).toEqual(saved[0]);
    expect(saved[0]).toMatchObject({ code: 'ABC234', by: 'Anna' });
    expect(saved[0].placings.map((p) => p.account).sort()).toEqual(['Anna', 'Bruno']);
    expect(() => core.start(tokens[1])).toThrow('almeno 2');
    say(tokens[0], { t: 'again' });
    core.start(tokens[1]);
    finish();
    expect(saved).toHaveLength(3);
    expect(saved[2].recordId).not.toBe(saved[0].recordId);
  });

  it('chat: arriva a tutti, resta tra le partite e non svela i token', () => {
    const { core, tokens, sent, finish, say } = room({}, ['Anna', 'Bruno']);
    const [anna, bruno] = tokens;
    const last = (t: string) => sent.filter((m) => m.token === t && m.msg.t === 'chat').at(-1)?.msg;
    say(anna, { t: 'chat', text: '  ciao   a tutti ' });
    expect(last(anna)).toEqual({ t: 'chat', messages: [{ id: 1, name: 'Anna', text: 'ciao a tutti', mine: true, seat: 0 }] });
    expect(last(bruno)).toEqual({ t: 'chat', messages: [{ id: 1, name: 'Anna', text: 'ciao a tutti', mine: false, seat: 0 }] });
    expect(() => say(anna, { t: 'chat', text: 'spam' })).toThrow('alla volta');
    say(bruno, { t: 'chat', text: '   ' });
    expect(core.data.chat).toHaveLength(1);
    expect(() => say('estraneo', { t: 'chat', text: 'x' })).toThrow('Non sei più');
    core.start(anna);
    finish();
    for (let i = 0; i < 40; i++) {
      vi.advanceTimersByTime(1000);
      say(bruno, { t: 'chat', text: 'x'.repeat(500) });
    }
    say(anna, { t: 'again' });
    expect(core.data.chat).toHaveLength(30);
    expect(core.data.chat!.at(-1)).toMatchObject({ id: 41, text: 'x'.repeat(200) });
    // Chi si ricollega ritrova la chat.
    const got: ServerMessage[] = [];
    handleRoomMessage(core, () => core, { token: null, send: (m) => void got.push(m) }, { t: 'rejoin', token: anna });
    expect(got.at(-1)).toMatchObject({ t: 'chat' });
    expect(JSON.stringify(got.at(-1))).not.toContain(bruno);
  });

  it('da eliminato si vedono le carte solo di chi accetta, e solo da eliminato', () => {
    const { core, tokens, sent } = room({}, ['Anna', 'Bruno', 'Carla']);
    const [anna, bruno, carla] = tokens;
    core.start(anna);
    const s = core.data.state!;
    const last = (t: string) =>
      sent.filter((m) => m.token === t && m.msg.t === 'game').at(-1)!.msg as Extract<ServerMessage, { t: 'game' }>;
    const send = (token: string, m: ClientMessage) =>
      handleRoomMessage(core, () => core, { token, send: () => undefined }, m);

    expect(() => send(anna, { t: 'askHand', seat: 1 })).toThrow('eliminato');
    s.alive[0] = false;
    s.hands[0] = [];
    expect(() => send(anna, { t: 'askHand', seat: 0 })).toThrow('non è più in gioco');
    expect(() => send(anna, { t: 'askHand', seat: 9 })).toThrow('non è più in gioco');
    send(anna, { t: 'askHand', seat: 1 });
    expect(last(bruno).peeks).toEqual([{ from: 0, to: 1, ok: false }]);
    expect(last(carla).peeks).toEqual([]);
    expect(last(anna).obs.knownHands[1]).toBeNull();
    send(carla, { t: 'answerHand', seat: 0, ok: true }); // non era per lei
    expect(last(anna).obs.knownHands[1]).toBeNull();
    send(bruno, { t: 'answerHand', seat: 0, ok: true });
    expect(last(anna).obs.knownHands[1]).toEqual(s.hands[1]);
    expect(last(anna).obs.knownHands[2]).toBeNull();
    expect(last(carla).obs.knownHands[1]).toBeNull();
    send(bruno, { t: 'answerHand', seat: 0, ok: false });
    expect(last(anna).obs.knownHands[1]).toBeNull();
    expect(sent.some((m) => m.token === anna && m.msg.t === 'error' && /non ti mostra più/.test(m.msg.message))).toBe(true);
    // Se chi deve rispondere esce, al suo posto accetta il bot.
    send(anna, { t: 'askHand', seat: 2 });
    core.leave(carla);
    expect(last(anna).obs.knownHands[2]).toEqual(s.hands[2]);
  });

  it('ognuno mostra il proprio dorso, anche nella partita successiva', () => {
    const { core, tokens, sent, finish, say } = room({}, ['Anna', 'Bruno']);
    const [anna, bruno] = tokens;
    const rejoin = (token: string, back: string) =>
      handleRoomMessage(core, () => core, { token: null, send: () => undefined }, { t: 'rejoin', token, back });
    rejoin(anna, 'fulmine');
    rejoin(bruno, 'inventato');
    core.start(anna);
    const backs = () => {
      const m = sent.filter((x) => x.token === bruno && x.msg.t === 'game').at(-1)!.msg;
      return m.t === 'game' ? m.backs!.slice(0, 3) : [];
    };
    expect(backs()).toEqual(['fulmine', null, null]);
    finish();
    say(anna, { t: 'again' });
    say(bruno, { t: 'again' });
    core.start(anna);
    expect(backs()[0]).toBe('fulmine');
  });

  it('la stanza di un campionato viene annunciata una volta, alla creazione', () => {
    const opened: unknown[] = [];
    const { core } = room({}, []);
    const host = { ...(core as unknown as { host: RoomHost }).host, announceRoom: (r: unknown) => void opened.push(r) };
    const create = (settings: RoomSettings) =>
      handleRoomMessage(
        null,
        (s) => new RoomCore(newRoomData('NEWS', s), host),
        { token: null, account: account('Anna'), send: () => undefined },
        { t: 'create', name: 'La Anna', settings },
      )!;
    const base = { numPlayers: 4, hints: false, botLevel: 'facile' as const };
    create(base);
    expect(opened).toEqual([]);
    create({ ...base, championship: { code: 'ABC234', name: 'Natale' } }).addPlayer('Bruno', account('Bruno'));
    expect(opened).toEqual([{ championship: 'ABC234', room: 'NEWS', by: 'Anna' }]);
  });

  it('il tavolo si allarga con chi entra, fino a 6; i bot riempiono solo i posti vuoti', () => {
    const { core, tokens, finish, say } = room({ numPlayers: 3 }, ['Anna', 'Bruno']);
    const [anna, bruno] = tokens;
    say(anna, { t: 'players', numPlayers: 5 });
    expect(() => say(bruno, { t: 'players', numPlayers: 3 })).toThrow('host');
    say(anna, { t: 'players', numPlayers: 99 });
    expect(core.data.settings.numPlayers).toBe(6);
    say(anna, { t: 'players', numPlayers: 3 });
    for (const n of ['Carla', 'Dario', 'Elena', 'Fabio']) core.addPlayer(n);
    expect(() => core.addPlayer('Gino')).toThrow('piena');
    core.leave(core.data.seats[5].token);
    core.start(anna);
    expect(names(core)).toEqual(['Anna', 'Bruno', 'Carla', 'Dario', 'Elena']);
    expect(core.data.state!.numPlayers).toBe(5);
    expect(() => say(anna, { t: 'players', numPlayers: 4 })).toThrow('iniziata');
    finish();
    say(anna, { t: 'again' });
    say(bruno, { t: 'again' });
    core.start(anna);
    expect(names(core)).toEqual(['Anna', 'Bruno', 'Bot 1']); // resta la scelta dell'host
  });
});
