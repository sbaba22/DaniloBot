/** Statistiche personali, calcolate dal registro delle partite. */

import { type GameRecord, finishingOrder } from './records';
import { MAX_CARDS } from './rules';

export interface RoundStats {
  rounds: number;
  /** Round con prese fatte uguali a quelle dichiarate. */
  exact: number;
  livesLost: number;
}

export interface RivalStats {
  name: string;
  games: number;
  /** Partite in cui sono arrivato prima, o dopo; il resto sono pareggi. */
  ahead: number;
  behind: number;
}

export interface PersonalStats {
  /** Partite finite. */
  games: number;
  wins: number;
  /** Media dei piazzamenti (1 = primo); null senza partite finite. */
  averagePlace: number | null;
  /** Tutti i round giocati, anche di partite interrotte. */
  total: RoundStats;
  /** Round sbagliati facendo meno prese di quelle dichiarate, o di più. */
  tooFew: number;
  tooMany: number;
  /** Per numero di carte, da 6 a 1. */
  byCards: ({ cards: number } & RoundStats)[];
  /** Persone con un account incontrate nelle partite finite, dalle più frequenti. */
  rivals: RivalStats[];
}

/**
 * Il mio posto in una partita, o null se non si sa. Con l'accesso fatto conta
 * l'account; altrimenti il posto salvato dal dispositivo, o l'unica persona.
 */
export function mySeat(r: GameRecord, username: string | null): number | null {
  if (username) {
    const i = r.players.findIndex((p) => p.account === username);
    if (i >= 0) return i;
  }
  const humans = r.players.flatMap((p, i) => (p.kind === 'human' ? [i] : []));
  const seat = r.me ?? (humans.length === 1 ? humans[0] : null);
  // Partita di un altro account giocata dallo stesso dispositivo.
  if (seat === null || (username && r.players[seat]?.account)) return null;
  return seat;
}

export function personalStats(records: GameRecord[], username: string | null): PersonalStats {
  const empty = (): RoundStats => ({ rounds: 0, exact: 0, livesLost: 0 });
  const byCards = Array.from({ length: MAX_CARDS }, (_, i) => ({ cards: MAX_CARDS - i, ...empty() }));
  const s = { games: 0, wins: 0, total: empty(), tooFew: 0, tooMany: 0 };
  const rivals = new Map<string, RivalStats>();
  let places = 0;

  for (const r of records) {
    const me = mySeat(r, username);
    if (me === null) continue;

    for (const round of r.rounds) {
      const declared = round.declarations[me];
      if (declared === null || declared === undefined) continue; // già eliminato
      const diff = round.tricksWon[me] - declared;
      for (const t of [s.total, byCards[MAX_CARDS - round.cardsPerPlayer]]) {
        t.rounds++;
        if (diff === 0) t.exact++;
        t.livesLost += round.livesLost[me];
      }
      if (diff < 0) s.tooFew++;
      if (diff > 0) s.tooMany++;
    }

    const order = finishingOrder(r);
    if (!order) continue;
    const group = (p: number) => order.findIndex((g) => g.includes(p));
    const mine = group(me);
    s.games++;
    if (r.winner === me) s.wins++;
    places += 1 + order.slice(0, mine).flat().length;
    r.players.forEach((p, i) => {
      if (i === me || p.kind !== 'human' || !p.account) return;
      const v = rivals.get(p.account) ?? { name: p.account, games: 0, ahead: 0, behind: 0 };
      v.games++;
      if (mine < group(i)) v.ahead++;
      if (mine > group(i)) v.behind++;
      rivals.set(p.account, v);
    });
  }
  return {
    ...s,
    averagePlace: s.games > 0 ? places / s.games : null,
    byCards,
    rivals: [...rivals.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)),
  };
}
