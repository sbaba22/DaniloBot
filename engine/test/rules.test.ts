import { describe, expect, it } from 'vitest';
import { ACE_OF_COINS, cardCode, parseCard } from '../src/cards';
import { mulberry32 } from '../src/rng';
import {
  GameState,
  applyMove,
  cardsForRound,
  legalMoves,
  newGame,
  nextRound,
  trickWinner,
} from '../src/rules';

const c = parseCard;

/** Stato pronto per la fase di gioco con mani scelte a mano. */
function setup(hands: string[][], declarations: number[], dealer = hands.length - 1): GameState {
  const state = newGame(hands.length, mulberry32(1), { dealer });
  state.cardsPerPlayer = hands[0].length;
  state.hands = hands.map((h) => h.map(c));
  for (const d of declarations) applyMove(state, { type: 'declare', n: d });
  return state;
}

describe('carte', () => {
  it('ordine: denari > coppe > spade > bastoni, re > ... > asso', () => {
    expect(c('RD')).toBeGreaterThan(c('2D'));
    expect(c('2D')).toBeGreaterThan(c('RC'));
    expect(c('AC')).toBeGreaterThan(c('RS'));
    expect(c('AS')).toBeGreaterThan(c('RB'));
    expect(c('AB')).toBe(0);
    expect(c('AD')).toBe(ACE_OF_COINS);
  });
  it('codici reversibili', () => {
    for (let i = 0; i < 40; i++) expect(parseCard(cardCode(i))).toBe(i);
  });
});

describe('vincitore della presa', () => {
  it('vince la carta più forte, senza obbligo di seme', () => {
    expect(
      trickWinner([
        { player: 0, card: c('RB'), aceHigh: false },
        { player: 1, card: c('2C'), aceHigh: false },
        { player: 2, card: c('FS'), aceHigh: false },
      ]),
    ).toBe(1);
  });
  it('asso di denari alto batte tutto', () => {
    expect(
      trickWinner([
        { player: 0, card: c('RD'), aceHigh: false },
        { player: 1, card: ACE_OF_COINS, aceHigh: true },
      ]),
    ).toBe(1);
  });
  it('asso di denari basso perde contro tutto, anche contro l\'asso di bastoni', () => {
    expect(
      trickWinner([
        { player: 0, card: ACE_OF_COINS, aceHigh: false },
        { player: 1, card: c('AB'), aceHigh: false },
      ]),
    ).toBe(1);
  });
});

describe('round e dichiarazioni', () => {
  it('ciclo delle carte 6..1 e poi di nuovo 6', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 11, 12].map(cardsForRound)).toEqual([6, 5, 4, 3, 2, 1, 6, 1, 6]);
  });

  it('dichiara per primo chi segue il mazziere; il mazziere ha il vincolo', () => {
    const s = newGame(4, mulberry32(2), { dealer: 1 });
    expect(s.toMove).toBe(2);
    applyMove(s, { type: 'declare', n: 2 });
    applyMove(s, { type: 'declare', n: 1 });
    applyMove(s, { type: 'declare', n: 1 });
    expect(s.toMove).toBe(1);
    const legal = legalMoves(s).map((m) => (m.type === 'declare' ? m.n : -1));
    expect(legal).not.toContain(2); // 2+1+1+2 = 6 vietato
    expect(legal).toContain(3);
    expect(() => applyMove(s, { type: 'declare', n: 2 })).toThrow();
    applyMove(s, { type: 'declare', n: 0 });
    expect(s.phase).toBe('play');
    expect(s.toMove).toBe(2); // apre chi ha dichiarato per primo
  });

  it('nel round da 1 carta il mazziere non ha vincoli', () => {
    const s = newGame(3, mulberry32(3), { dealer: 0 });
    // salta al round da 1 carta
    s.phase = 'roundOver';
    s.roundIndex = 4;
    nextRound(s, mulberry32(4));
    expect(s.cardsPerPlayer).toBe(1);
    applyMove(s, { type: 'declare', n: 0 });
    applyMove(s, { type: 'declare', n: 1 });
    const legal = legalMoves(s).map((m) => (m.type === 'declare' ? m.n : -1));
    expect(legal).toEqual([0, 1]);
  });

  it('il mazziere ruota a ogni round', () => {
    const s = newGame(3, mulberry32(5), { dealer: 0 });
    s.phase = 'roundOver';
    nextRound(s, mulberry32(6));
    expect(s.dealer).toBe(1);
    expect(s.cardsPerPlayer).toBe(5);
  });
});

describe('gioco e vite', () => {
  it('chi vince la presa apre la successiva; vite perse = |dichiarate - fatte|', () => {
    // mazziere 2, dichiarano 0,1,2 nell'ordine: giocatore 0 -> 0, 1 -> 1, 2 -> ?
    const s = setup(
      [
        ['RD', 'AB'],
        ['2B', '3B'],
        ['RC', '4B'],
      ],
      [0, 1, 0],
    );
    expect(s.phase).toBe('play');
    expect(s.toMove).toBe(0);
    applyMove(s, { type: 'play', card: c('RD'), aceHigh: false });
    applyMove(s, { type: 'play', card: c('2B'), aceHigh: false });
    applyMove(s, { type: 'play', card: c('RC'), aceHigh: false });
    expect(s.tricksWon).toEqual([1, 0, 0]);
    expect(s.toMove).toBe(0);
    applyMove(s, { type: 'play', card: c('AB'), aceHigh: false });
    applyMove(s, { type: 'play', card: c('3B'), aceHigh: false });
    applyMove(s, { type: 'play', card: c('4B'), aceHigh: false });
    expect(s.tricksWon).toEqual([1, 0, 1]);
    expect(s.phase).toBe('roundOver');
    expect(s.roundLivesLost).toEqual([1, 1, 1]);
    expect(s.lives).toEqual([2, 2, 2]);
  });

  it('due mosse per l\'asso di denari (alto/basso)', () => {
    const s = setup([['AD'], ['2B'], ['3B']], [0, 0, 0]);
    const moves = legalMoves(s);
    expect(moves).toHaveLength(2);
  });

  it('se gli ultimi escono insieme vince chi ha perso meno vite', () => {
    const s = setup([['RD'], ['2B'], ['3B']], [0, 1, 1]);
    s.lives = [1, 1, 1];
    for (const card of ['RD', '2B', '3B']) {
      applyMove(s, { type: 'play', card: c(card), aceHigh: false });
    }
    // tutti sbagliano di 1 e restano a 0 vite
    expect(s.phase).toBe('roundOver'); // pareggio a tre: si continua
    expect(s.alive).toEqual([true, true, true]);
  });

  it('partite casuali complete terminano sempre con un vincitore', () => {
    const rng = mulberry32(42);
    for (let g = 0; g < 200; g++) {
      const s = newGame(3 + (g % 4), rng);
      let guard = 0;
      while (s.phase !== 'gameOver') {
        if (s.phase === 'roundOver') nextRound(s, rng);
        const moves = legalMoves(s);
        applyMove(s, moves[Math.floor(rng() * moves.length)]);
        if (++guard > 100000) throw new Error('loop');
      }
      expect(s.winner).not.toBeNull();
      expect(s.alive.filter(Boolean)).toHaveLength(1);
    }
  });
});
