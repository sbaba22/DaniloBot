import { describe, expect, it } from 'vitest';
import { ACE_OF_COINS } from '../src/cards';
import { BACKS, isUnlocked } from '../src/cosmetics';
import { GameRecord, RoundRecord, newRecord } from '../src/records';
import { skillStats } from '../src/skill';

const NAMES = ['Anna', 'Bruno', 'Carla', 'Dario'];
let day = 0;

/** Partita classificata; `lost` = vite perse da ognuno, round per round. Chi perde vite manca una presa in più. */
function ranked(lost: number[][], winner: number, cards = 6): GameRecord {
  const out = [0, 0, 0, 0];
  const rounds = lost.map((l, i): RoundRecord => {
    const r: RoundRecord = {
      roundIndex: i,
      cardsPerPlayer: cards,
      dealer: 0,
      hands: [],
      declarations: out.map((n) => (n >= 3 ? null : 1)),
      tricksWon: l.map((n) => 1 + n),
      livesLost: l,
    };
    l.forEach((n, p) => (out[p] += n));
    return r;
  });
  return {
    ...newRecord('multiplayer', NAMES.map((name) => ({ name, kind: 'human', account: name }))),
    startedAt: String(++day).padStart(4, '0'),
    tags: ['classificata'],
    rounds,
    winner,
  };
}
const flawless = () => ranked([[0, 3, 1, 1], [0, 0, 2, 2]], 0);
const skill = (...r: GameRecord[]) => skillStats(r, 'Anna');

describe('prove di abilità', () => {
  it('contano solo le classificate, e non se un bot ha giocato per me', () => {
    expect(skill(flawless())).toMatchObject({ winStreak: 1, exactStreak: 2, boldest: 1 });
    const none = { winStreak: 0, exactStreak: 0, boldest: 0 };
    expect(skill({ ...flawless(), tags: ['campionato:ABC234'] })).toMatchObject(none);
    expect(skill({ ...flawless(), tags: ['classificata', 'campionato:ABC234'] }).winStreak).toBe(1);
    const helped = flawless();
    helped.rounds[1].substituted = [0];
    expect(skill(helped)).toMatchObject(none);
    helped.rounds[1].substituted = [2];
    expect(skill(helped).winStreak).toBe(1);
  });

  it('le serie seguono la data e si interrompono', () => {
    const [a, b] = [flawless(), flawless()];
    const lost = ranked([[3, 0, 1, 1], [0, 0, 2, 2]], 1);
    const c = flawless();
    expect(skill(c, b, lost, a)).toMatchObject({ winStreak: 2, exactStreak: 4 });
  });

  it("Asso di Denari: contano solo i round in cui l'ho ricevuto", () => {
    const withAce = (lost: number[][], mine: boolean[]) => {
      const r = ranked(lost, 0);
      r.rounds.forEach((x, i) => (x.hands = [[mine[i] ? ACE_OF_COINS : 1], [mine[i] ? 1 : ACE_OF_COINS], [2], [3]]));
      return r;
    };
    // Senza l'asso perdo una vita: non interrompe la serie.
    expect(skill(withAce([[0, 1, 0, 0], [1, 1, 0, 0], [0, 1, 3, 3]], [true, false, true])).aceStreak).toBe(2);
    expect(skill(withAce([[0, 1, 0, 0], [1, 1, 0, 0], [0, 1, 3, 3]], [true, true, true])).aceStreak).toBe(1);
  });

  it('round da 1 carta: vale solo se qualcun altro perde vite', () => {
    expect(skill(ranked([[0, 1, 0, 0], [0, 1, 1, 0], [0, 1, 2, 3]], 0, 1)).oneCardStreak).toBe(3);
    expect(skill(ranked([[0, 1, 0, 0], [0, 0, 0, 0], [0, 2, 3, 3]], 0, 1)).oneCardStreak).toBe(1);
    expect(skill(flawless()).oneCardStreak).toBe(0);
  });

  it('Elo e campionati', () => {
    const elo = (after: number) => ({ ...flawless(), elo: [{ username: 'Anna', place: 1, before: 1000, after }] });
    expect(skill(elo(1120), elo(1080)).eloPeak).toBe(1120);
    const won = [{ wonBy: ['Anna'] }, { wonBy: ['Bruno'] }, {}];
    expect(skillStats([], 'Anna', won).championshipsWon).toBe(1);
    expect(skillStats([], null, won).championshipsWon).toBe(0);
    const open = BACKS.filter((x) => isUnlocked(x, skillStats([elo(1120)], 'Anna', won))).map((x) => x.id);
    expect(open).toEqual(['classico', 'blu', 'verde', 'vortice', 'pietra']);
  });
});
