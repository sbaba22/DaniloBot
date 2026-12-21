/**
 * Punteggio Elo per partite da 3 a 6 giocatori.
 *
 * Una partita vale come un duello contro ogni avversario: vinto se si è
 * arrivati più avanti, pari se si è usciti insieme. I punti in palio crescono
 * con il numero di giocatori, perché vincere in 6 è più difficile che in 3.
 */

export const START_ELO = 1000;
/** Nelle prime partite il punteggio si muove il doppio, per assestarsi in fretta. */
export const PROVISIONAL_GAMES = 10;

export interface EloPlayer {
  elo: number;
  games: number;
  /** Piazzamento: 1 = primo; a pari merito lo stesso numero. */
  place: number;
}

export function eloDeltas(players: readonly EloPlayer[]): number[] {
  const n = players.length;
  if (n < 2) return players.map(() => 0);
  const kPerDuel = (8 * n) / (n - 1);
  return players.map((p, i) => {
    let sum = 0;
    players.forEach((q, j) => {
      if (i === j) return;
      const score = p.place < q.place ? 1 : p.place === q.place ? 0.5 : 0;
      sum += score - 1 / (1 + 10 ** ((q.elo - p.elo) / 400));
    });
    const k = p.games < PROVISIONAL_GAMES ? kPerDuel * 2 : kPerDuel;
    return Math.round(k * sum) || 0; // niente "-0"
  });
}

/** Da gruppi in ordine di arrivo (il primo ha vinto) ai piazzamenti: 1, 2, 2, 4… */
export function placesFromRanking(ranking: readonly (readonly string[])[]): Map<string, number> {
  const places = new Map<string, number>();
  let next = 1;
  for (const group of ranking) {
    for (const id of group) places.set(id, next);
    next += group.length;
  }
  return places;
}
