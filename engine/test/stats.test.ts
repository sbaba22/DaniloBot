import { describe, expect, it } from 'vitest';
import { GameRecord, PlayerRecord, RoundRecord, newRecord } from '../src/records';
import { mySeat, personalStats } from '../src/stats';

const human = (name: string, account?: string): PlayerRecord => ({ name, kind: 'human', ...(account && { account }) });
const bot: PlayerRecord = { name: 'Bot 1', kind: 'bot' };

const round = (cardsPerPlayer: number, declarations: (number | null)[], tricksWon: number[]): RoundRecord => ({
  roundIndex: 6 - cardsPerPlayer,
  cardsPerPlayer,
  dealer: 0,
  hands: [],
  declarations,
  tricksWon,
  livesLost: declarations.map((d, p) => (d === null ? 0 : Math.abs(d - tricksWon[p]))),
});

const game = (players: PlayerRecord[], rounds: RoundRecord[], winner: number | null): GameRecord => ({
  ...newRecord('multiplayer', players),
  rounds,
  winner,
});

describe('statistiche personali', () => {
  // Bruno esce al primo round, Carla al secondo, vince Anna.
  const full = game(
    [human('A', 'Anna'), human('B', 'Bruno'), human('C', 'Carla')],
    [round(6, [2, 3, 0], [3, 0, 3 - 2]), round(5, [1, null, 5], [1, 0, 3])],
    0,
  );

  it('round, errori, piazzamenti e confronti', () => {
    const s = personalStats([full], 'Anna');
    expect(s).toMatchObject({ games: 1, wins: 1, averagePlace: 1, tooFew: 0, tooMany: 1 });
    expect(s.total).toEqual({ rounds: 2, exact: 1, livesLost: 1 });
    expect(s.byCards.map((c) => [c.cards, c.rounds])).toEqual([[6, 1], [5, 1], [4, 0], [3, 0], [2, 0], [1, 0]]);
    expect(s.rivals).toEqual([
      { name: 'Bruno', games: 1, ahead: 1, behind: 0 },
      { name: 'Carla', games: 1, ahead: 1, behind: 0 },
    ]);
    const b = personalStats([full], 'Bruno');
    expect(b).toMatchObject({ games: 1, wins: 0, averagePlace: 3, tooFew: 1 });
    expect(b.total.rounds).toBe(1); // non conta i round da eliminato
  });

  it('partita non finita: contano solo i round', () => {
    const s = personalStats([{ ...full, winner: null, rounds: full.rounds.slice(0, 1) }], 'Anna');
    expect(s).toMatchObject({ games: 0, averagePlace: null, rivals: [], total: { rounds: 1 } });
  });

  it('riconosce il mio posto, senza prendere le partite di altri', () => {
    expect(mySeat(game([bot, human('Io')], [], null), null)).toBe(1);
    expect(mySeat(game([bot, human('Io')], [], null), 'Anna')).toBe(1);
    const two = game([human('X'), human('Y')], [], null);
    expect(mySeat(two, null)).toBeNull();
    expect(mySeat({ ...two, me: 1 }, null)).toBe(1);
    expect(mySeat({ ...full, me: 1 }, 'Dario')).toBeNull();
    expect(mySeat({ ...full, me: 1 }, 'Anna')).toBe(0);
  });
});
