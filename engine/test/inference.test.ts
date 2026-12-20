import { describe, expect, it } from 'vitest';
import { parseCard } from '../src/cards';
import { makeSampler, roundHistory } from '../src/inference';
import { observe } from '../src/observation';
import { mulberry32 } from '../src/rng';
import { GameState, applyMove, newGame } from '../src/rules';

const c = parseCard;

function setup(hands: string[][], declarations: number[]): GameState {
  const state = newGame(hands.length, mulberry32(1), { dealer: hands.length - 1 });
  state.cardsPerPlayer = hands[0].length;
  state.hands = hands.map((h) => h.map(c));
  for (const d of declarations) applyMove(state, { type: 'declare', n: d });
  return state;
}

describe('deduzione', () => {
  it('ricostruisce la storia del round in ordine', () => {
    const s = setup(
      [
        ['5C', '2S'],
        ['3C', '4S'],
        ['6C', '2B'],
      ],
      [1, 0, 0],
    );
    applyMove(s, { type: 'play', card: c('5C'), aceHigh: false });
    const h = roundHistory(observe(s, 2));
    expect(h.map((a) => a.player)).toEqual([0, 1, 2, 0]);
    expect(h[3].move).toEqual({ type: 'play', card: c('5C'), aceHigh: false });
  });

  it('round da 1 carta: chi dichiara 1 vedendo la mia carta la rende probabilmente bassa', () => {
    // Il giocatore 0 vede AB, 2B e la mia carta: se dichiara 1 pensa che la mia sia bassa.
    const s = setup([['7C'], ['AB'], ['2B'], ['RD']], []);
    applyMove(s, { type: 'declare', n: 1 });
    const obs = observe(s, 3);
    expect(obs.knownHands[3]).toBeNull();

    const rng = mulberry32(5);
    const draws = 3000;
    const weighted = makeSampler(obs, rng, { poolSize: 2000 });
    let meanWeighted = 0;
    for (let i = 0; i < draws; i++) meanWeighted += weighted().hands[3][0];
    meanWeighted /= draws;

    // Senza deduzione la media delle carte possibili è circa 21.
    expect(meanWeighted).toBeLessThan(16);
  });

  it('round da 1 carta: chi dichiara 0 vedendo la mia carta la rende probabilmente alta', () => {
    const s = setup([['7C'], ['AB'], ['2B'], ['RD']], []);
    applyMove(s, { type: 'declare', n: 0 });
    const obs = observe(s, 3);
    const sample = makeSampler(obs, mulberry32(6), { poolSize: 2000 });
    let mean = 0;
    for (let i = 0; i < 3000; i++) mean += sample().hands[3][0];
    expect(mean / 3000).toBeGreaterThan(24);
  });
});
