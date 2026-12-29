/**
 * Prove di abilità per gli sblocchi: contano solo le partite classificate,
 * libere o di campionato, più i campionati vinti.
 */

import { ACE_OF_COINS } from './cards';
import { type GameRecord, finishingOrder } from './records';
import { mySeat } from './stats';

export interface SkillStats {
  /** Dichiarazioni esatte di fila, anche tra partite diverse. */
  exactStreak: number;
  /** Dichiarazione più alta rispettata. */
  boldest: number;
  winStreak: number;
  /** Tra i soli round in cui ho ricevuto l'Asso di Denari: di fila senza perdere vite. */
  aceStreak: number;
  /** Tra i soli round da 1 carta: di fila senza perdere vite mentre qualcun altro ne perde. */
  oneCardStreak: number;
  /** Elo più alto raggiunto alla fine di una partita; 0 = nessuna. */
  eloPeak: number;
  championshipsWon: number;
}

export const isRanked = (r: GameRecord) => r.tags.includes('classificata');

/** Conta quante volte di fila riesce qualcosa e ricorda il massimo. */
class Streak {
  best = 0;
  private now = 0;
  add(ok: boolean): void {
    this.now = ok ? this.now + 1 : 0;
    this.best = Math.max(this.best, this.now);
  }
}

export function skillStats(
  records: GameRecord[],
  username: string | null,
  championships: { wonBy?: string[] }[] = [],
): SkillStats {
  const [exact, wins, ace, oneCard] = [new Streak(), new Streak(), new Streak(), new Streak()];
  let boldest = 0;
  let eloPeak = 0;
  const ranked = records.filter(isRanked).sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  for (const r of ranked) {
    const me = mySeat(r, username);
    // Se un bot ha giocato al posto mio, anche solo un round, la partita non vale.
    if (me === null || r.rounds.some((round) => round.substituted?.includes(me))) continue;

    for (const round of r.rounds) {
      const declared = round.declarations[me];
      if (declared === null || declared === undefined) continue; // già eliminato
      const ok = round.tricksWon[me] === declared;
      exact.add(ok);
      if (ok) boldest = Math.max(boldest, declared);
      if (round.hands[me]?.includes(ACE_OF_COINS)) ace.add(ok);
      if (round.cardsPerPlayer === 1) oneCard.add(ok && round.livesLost.some((n, p) => p !== me && n > 0));
    }
    if (finishingOrder(r)) wins.add(r.winner === me);
    eloPeak = Math.max(eloPeak, r.elo?.find((e) => e.username === r.players[me].account)?.after ?? 0);
  }
  return {
    exactStreak: exact.best,
    boldest,
    winStreak: wins.best,
    aceStreak: ace.best,
    oneCardStreak: oneCard.best,
    eloPeak,
    championshipsWon: username ? championships.filter((c) => c.wonBy?.includes(username)).length : 0,
  };
}
