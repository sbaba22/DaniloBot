/**
 * Punteggio dei giocatori, ricalcolato ogni volta su tutto lo storico.
 *
 * Con pochi giocatori, poche partite e tanta fortuna, l'Elo classico (che
 * aggiorna il punteggio partita per partita) dipende dall'ordine delle partite
 * e tratta allo stesso modo chi ha giocato 3 partite e chi 80. Qui invece:
 *
 * - ogni partita vale come un duello contro ogni avversario (vinto se si è
 *   arrivati più avanti, pari se si è usciti insieme), con il modello di
 *   Bradley-Terry sulla stessa scala dell'Elo (400 punti = 10 a 1);
 * - i punteggi sono quelli che spiegano meglio TUTTE le partite insieme
 *   (l'ordine non conta, e battere qualcuno vale di più se poi si rivela forte);
 * - si parte dall'ipotesi "tutti nella media" (1000 ± PRIOR_SD): poche partite
 *   spostano poco il punteggio, e l'incertezza (sd) dice quanto è affidabile.
 *
 * È l'idea della "Whole History Rating" di Rémi Coulom, senza la variazione
 * nel tempo: con una dozzina di amici il calcolo costa pochi millisecondi.
 */

export const START_ELO = 1000;
/** Quanto si ipotizza che i giocatori differiscano tra loro, prima di vederli giocare. */
export const PRIOR_SD = 120;
/** Sotto queste partite il punteggio è mostrato come "in valutazione". */
export const PROVISIONAL_GAMES = 5;

/** Una partita: per ogni giocatore il piazzamento (1 = primo; a pari merito lo stesso numero). */
export type PlacedGame = readonly { id: string; place: number }[];

export interface Rating {
  id: string;
  /** Punteggio, sulla scala dell'Elo. */
  rating: number;
  /** Incertezza del punteggio (deviazione standard). */
  sd: number;
  games: number;
  wins: number;
}

const SCALE = Math.log(10) / 400;

/** Punteggi di tutti i giocatori che compaiono nelle partite (più `extra`, anche senza partite). */
export function computeRatings(games: readonly PlacedGame[], extra: readonly string[] = []): Map<string, Rating> {
  const ids: string[] = [];
  const index = new Map<string, number>();
  const add = (id: string) => {
    if (!index.has(id)) {
      index.set(id, ids.length);
      ids.push(id);
    }
  };
  for (const g of games) for (const p of g) add(p.id);
  for (const id of extra) add(id);
  const n = ids.length;
  const gamesCount = new Array<number>(n).fill(0);
  const wins = new Array<number>(n).fill(0);

  // Duelli: [i, j, risultato di i (1, 0.5, 0), peso]
  const duels: [number, number, number, number][] = [];
  for (const g of games) {
    const k = g.length;
    if (k < 2) continue;
    const best = Math.min(...g.map((p) => p.place));
    for (const p of g) {
      const i = index.get(p.id)!;
      gamesCount[i]++;
      if (p.place === best) wins[i]++;
    }
    // Peso 2/k per duello: ogni partita conta per ciascuno 2(k-1)/k duelli
    // (1,33 in 3, 1,67 in 6): più avversari danno più informazione, ma i duelli
    // della stessa partita non sono indipendenti.
    const w = 2 / k;
    for (let a = 0; a < k; a++) {
      for (let b = a + 1; b < k; b++) {
        const pa = g[a].place;
        const pb = g[b].place;
        duels.push([index.get(g[a].id)!, index.get(g[b].id)!, pa < pb ? 1 : pa === pb ? 0.5 : 0, w]);
      }
    }
  }

  // Massimo a posteriori con il metodo di Newton (la funzione è concava).
  const priorPrecision = 1 / (PRIOR_SD * SCALE) ** 2;
  const s = new Array<number>(n).fill(0);
  let hessian: number[][] = [];
  for (let iter = 0; iter < 100; iter++) {
    const grad = s.map((x) => -x * priorPrecision);
    hessian = Array.from({ length: n }, (_, i) => {
      const row = new Array<number>(n).fill(0);
      row[i] = priorPrecision;
      return row;
    });
    for (const [i, j, y, w] of duels) {
      const p = 1 / (1 + Math.exp(s[j] - s[i]));
      grad[i] += w * (y - p);
      grad[j] -= w * (y - p);
      const h = w * p * (1 - p);
      hessian[i][i] += h;
      hessian[j][j] += h;
      hessian[i][j] -= h;
      hessian[j][i] -= h;
    }
    const step = solve(hessian, grad);
    let maxStep = 0;
    for (let i = 0; i < n; i++) {
      s[i] += step[i];
      maxStep = Math.max(maxStep, Math.abs(step[i]));
    }
    if (maxStep < 1e-9) break;
  }

  const covariance = invert(hessian);
  const out = new Map<string, Rating>();
  ids.forEach((id, i) => {
    out.set(id, {
      id,
      rating: Math.round(START_ELO + s[i] / SCALE),
      sd: Math.round(Math.sqrt(covariance[i]?.[i] ?? 1 / priorPrecision) / SCALE),
      games: gamesCount[i],
      wins: wins[i],
    });
  });
  return out;
}

/** In ordine di classifica: punteggio, poi vittorie, poi nome. */
export function sortRatings<T extends { rating: number; wins: number; id: string }>(list: T[]): T[] {
  return list.sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.id.localeCompare(b.id));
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

/** Risolve A x = b (A simmetrica definita positiva, piccola) con l'eliminazione di Gauss. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
    [m[c], m[piv]] = [m[piv], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      if (f !== 0) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

function invert(a: number[][]): number[][] {
  const n = a.length;
  const cols = Array.from({ length: n }, (_, j) => solve(a, Array.from({ length: n }, (_, i) => (i === j ? 1 : 0))));
  return Array.from({ length: n }, (_, i) => cols.map((col) => col[i]));
}
