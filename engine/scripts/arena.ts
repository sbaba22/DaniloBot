/**
 * Arena: fa giocare dei bot tra loro e misura chi è più forte.
 *
 *   npm run arena -- --bots ismcts:2000,heuristic,heuristic,heuristic --games 200 --seed 1
 *
 * I bot ruotano di posto a ogni partita. Le metriche:
 *  - win%: percentuale di partite vinte
 *  - vite/round: vite perse in media per round giocato (più basso = meglio)
 */

import { botFromSpec } from '../src/bots';
import { playGame } from '../src/arena';
import { mulberry32 } from '../src/rng';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const specs = arg('bots', 'ismcts:1000,heuristic,heuristic,heuristic').split(',');
const games = Number(arg('games', '100'));
const seed = Number(arg('seed', '1'));

const bots = specs.map(botFromSpec);
const n = bots.length;
const wins = Array(n).fill(0);
const lost = Array(n).fill(0);
const played = Array(n).fill(0);
const rng = mulberry32(seed);
const t0 = Date.now();

for (let g = 0; g < games; g++) {
  // Il bot i siede al posto (i + g) % n
  const seats = Array.from({ length: n }, (_, s) => bots[(s - (g % n) + n) % n]);
  const res = playGame(seats, rng, g % n);
  for (let s = 0; s < n; s++) {
    const i = (s - (g % n) + n) % n;
    if (res.winner === s) wins[i]++;
    lost[i] += res.livesLost[s];
    played[i] += res.roundsPlayed[s];
  }
  if ((g + 1) % Math.max(1, Math.floor(games / 10)) === 0) {
    process.stderr.write(`  ${g + 1}/${games} partite\n`);
  }
}

console.log(`\n${games} partite, ${n} giocatori, seed ${seed}, ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
console.log('posto  bot              win%    vite/round');
for (let i = 0; i < n; i++) {
  console.log(
    `${String(i).padEnd(6)} ${specs[i].padEnd(16)} ${((100 * wins[i]) / games).toFixed(1).padStart(5)}%  ${(lost[i] / Math.max(1, played[i])).toFixed(3).padStart(8)}`,
  );
}
