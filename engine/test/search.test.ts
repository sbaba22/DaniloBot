import { describe, expect, it } from 'vitest';
import { parseCard } from '../src/cards';
import { heuristicBot, ismctsBot, randomBot } from '../src/bots';
import { playGame } from '../src/arena';
import { ismctsMove, ismctsSearch } from '../src/ismcts';
import { legalMovesObs, observe, playedCards, sampleState } from '../src/observation';
import { mulberry32 } from '../src/rng';
import { GameState, applyMove, newGame, nextRound } from '../src/rules';

const c = parseCard;

function setup(hands: string[][], declarations: number[]): GameState {
  const state = newGame(hands.length, mulberry32(1), { dealer: hands.length - 1 });
  state.cardsPerPlayer = hands[0].length;
  state.hands = hands.map((h) => h.map(c));
  for (const d of declarations) applyMove(state, { type: 'declare', n: d });
  return state;
}

describe('osservazione e determinizzazione', () => {
  it('vedo solo la mia mano nei round normali', () => {
    const s = newGame(4, mulberry32(7));
    const obs = observe(s, 2);
    expect(obs.knownHands[2]).toEqual(s.hands[2]);
    expect(obs.knownHands[0]).toBeNull();
  });

  it('nel round da 1 carta vedo le carte altrui ma non la mia', () => {
    const s = newGame(4, mulberry32(8));
    s.phase = 'roundOver';
    s.roundIndex = 4;
    nextRound(s, mulberry32(9));
    expect(s.cardsPerPlayer).toBe(1);
    const obs = observe(s, 2);
    expect(obs.knownHands[2]).toBeNull();
    expect(obs.knownHands[0]).toEqual(s.hands[0]);
  });

  it('i campioni rispettano le carte note e non duplicano carte', () => {
    const rng = mulberry32(10);
    const s = newGame(5, rng);
    applyMove(s, { type: 'declare', n: 1 });
    const obs = observe(s, 3);
    for (let i = 0; i < 100; i++) {
      const d = sampleState(obs, rng);
      expect(d.hands[3]).toEqual(s.hands[3]);
      const all = [...d.hands.flat(), ...playedCards(d)];
      expect(new Set(all).size).toBe(all.length);
      expect(d.hands.map((h) => h.length)).toEqual(s.hands.map((h) => h.length));
    }
  });
});

describe('ISMCTS', () => {
  it('ultimo di mano e mi serve una presa: vinco', () => {
    // tocca al 2, ultimo: 6C prende ora e poi 2B quasi certamente perde = 1 presa;
    // 2B ora e poi 6C rischia di non prendere più
    const s = setup(
      [
        ['5C', '2S'],
        ['3C', '4S'],
        ['6C', '2B'],
      ],
      [0, 0, 1],
    );
    applyMove(s, { type: 'play', card: c('5C'), aceHigh: false });
    applyMove(s, { type: 'play', card: c('3C'), aceHigh: false });
    const move = ismctsMove(observe(s, 2), mulberry32(11), { iterations: 500 });
    expect(move).toEqual({ type: 'play', card: c('6C'), aceHigh: false });
  });

  it('ultimo di mano e ho dichiarato 0: non prendo', () => {
    const s = setup(
      [
        ['5C', '2S'],
        ['3C', '4S'],
        ['6C', '2B'],
      ],
      [1, 0, 0],
    );
    applyMove(s, { type: 'play', card: c('5C'), aceHigh: false });
    applyMove(s, { type: 'play', card: c('3C'), aceHigh: false });
    const move = ismctsMove(observe(s, 2), mulberry32(12), { iterations: 500 });
    expect(move).toEqual({ type: 'play', card: c('2B'), aceHigh: false });
  });

  it('con l\'asso di denari nel round da 1 carta non sbaglio mai', () => {
    const s = setup([['AD'], ['RD'], ['RC']], [0, 1, 0]);
    // giocatore 0 ha dichiarato 0: deve giocare l'asso basso
    const move = ismctsMove(observe(s, 0), mulberry32(13), { iterations: 200 });
    expect(move).toEqual({ type: 'play', card: c('AD'), aceHigh: false });
  });

  it("con l'asso e un'altra carta tengo l'asso per ultimo", () => {
    // Ho dichiarato 1 con AD + 7S: giocando prima il 7S la presa è garantita
    // (se prende, asso basso; se no, asso alto). Giocare prima l'asso è un rischio.
    const s = setup(
      [
        ['AD', '7S'],
        ['3C', '4S'],
        ['6C', '2B'],
        ['RC', '5B'],
      ],
      [1, 0, 0, 0],
    );
    const stats = ismctsSearch(observe(s, 0), mulberry32(17), { iterations: 3000 });
    expect(stats[0].move).toEqual({ type: 'play', card: c('7S'), aceHigh: false });
    expect(stats[0].expectedLivesLost).toBe(0);
  });

  it("con l'asso come ultima carta scelgo sempre alto o basso nel modo giusto", () => {
    const s = setup([['AD'], ['RD'], ['RC']], [0, 1, 0]);
    s.cardsPerPlayer = 2; // non è il round da 1 carta: l'asso è l'ultima carta rimasta
    const stats = ismctsSearch(observe(s, 0), mulberry32(18), { iterations: 200 });
    expect(stats.map((x) => x.move)).toEqual([{ type: 'play', card: c('AD'), aceHigh: false }]);
  });

  it('restituisce statistiche per ogni mossa legale', () => {
    const s = newGame(4, mulberry32(14));
    const obs = observe(s, s.toMove);
    const stats = ismctsSearch(obs, mulberry32(15), { iterations: 300 });
    expect(stats).toHaveLength(legalMovesObs(obs).length);
  });

  it('partite complete tra bot diversi terminano', () => {
    const rng = mulberry32(16);
    const res = playGame([ismctsBot({ iterations: 100 }), heuristicBot, randomBot], rng);
    expect(res.winner).toBeGreaterThanOrEqual(0);
  });
});

describe('risolutore esatto', () => {
  it('trova la linea che rispetta il contratto', async () => {
    const { solveExact } = await import('../src/exact');
    // Il giocatore 2 ha dichiarato 1: con gioco ottimo nessuno deve sbagliare?
    const s = setup(
      [
        ['5C', '2S'],
        ['3C', '4S'],
        ['6C', '2B'],
      ],
      [1, 0, 0],
    );
    const r = solveExact(s);
    expect(r).toHaveLength(3);
    for (const v of r) expect(v).toBeGreaterThanOrEqual(0);
    expect(r.every((v) => v <= 1)).toBe(true);
  });

  it('ISMCTS con finale esatto sceglie le mosse ovvie', () => {
    const s = setup(
      [
        ['5C', '2S'],
        ['3C', '4S'],
        ['6C', '2B'],
      ],
      [0, 0, 1],
    );
    applyMove(s, { type: 'play', card: c('5C'), aceHigh: false });
    applyMove(s, { type: 'play', card: c('3C'), aceHigh: false });
    const move = ismctsMove(observe(s, 2), mulberry32(21), { iterations: 300, exactBelow: 12 });
    expect(move).toEqual({ type: 'play', card: c('6C'), aceHigh: false });
  });
});
