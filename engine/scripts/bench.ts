/**
 * Confronto a coppie tra due bot, in parallelo su tutti i core.
 *
 *   npm run bench -- --a ismcts:1000 --b heuristic --opp heuristic --players 4 --rounds 2000
 *
 * Risultato: vite perse per round da A e da B nello stesso posto con le stesse
 * carte. "diff" < 0 significa che A è migliore; l'intervallo è al 95%.
 */

import { Worker } from 'node:worker_threads';
import { cpus } from 'node:os';
import { PairedResult, PairedTask } from '../src/bench';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const a = arg('a', 'ismcts:1000');
const b = arg('b', 'heuristic');
const opp = arg('opp', 'heuristic');
const numPlayers = Number(arg('players', '4'));
const rounds = Number(arg('rounds', '1000'));
const seed0 = Number(arg('seed', '1')) * 1_000_003;
const threads = Math.min(Number(arg('threads', String(cpus().length))), rounds);

const tasks: PairedTask[] = Array.from({ length: rounds }, (_, i) => ({
  seed: seed0 + i,
  numPlayers,
  a,
  b,
  opp,
}));

const results: PairedResult[] = [];
const t0 = Date.now();

await Promise.all(
  Array.from({ length: threads }, (_, w) => {
    const chunk = tasks.filter((_, i) => i % threads === w);
    return new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL('./bench-worker.ts', import.meta.url), {
        workerData: chunk,
        execArgv: ['--import', 'tsx'],
      });
      worker.on('message', (r: PairedResult) => {
        results.push(r);
        if (results.length % Math.max(1, Math.floor(rounds / 10)) === 0) {
          process.stderr.write(`  ${results.length}/${rounds}\n`);
        }
      });
      worker.on('error', reject);
      worker.on('exit', () => resolve());
    });
  }),
);

function summary(rs: PairedResult[]) {
  const n = rs.length;
  const la = rs.reduce((s, r) => s + r.lostA, 0) / n;
  const lb = rs.reduce((s, r) => s + r.lostB, 0) / n;
  const diffs = rs.map((r) => r.lostA - r.lostB);
  const mean = diffs.reduce((s, d) => s + d, 0) / n;
  const variance = diffs.reduce((s, d) => s + (d - mean) ** 2, 0) / Math.max(1, n - 1);
  const ci = 1.96 * Math.sqrt(variance / n);
  return { n, la, lb, mean, ci };
}

const fmt = (x: number) => (x >= 0 ? ' ' : '') + x.toFixed(3);
console.log(
  `\nA=${a}  B=${b}  avversari=${opp}  giocatori=${numPlayers}  round=${rounds}  ${((Date.now() - t0) / 1000).toFixed(1)}s\n`,
);
console.log('carte    n     vite A   vite B   diff (A-B) ± 95%');
for (const cards of [6, 5, 4, 3, 2, 1, 0]) {
  const rs = cards === 0 ? results : results.filter((r) => r.cards === cards);
  if (rs.length === 0) continue;
  const s = summary(rs);
  console.log(
    `${(cards === 0 ? 'tutte' : String(cards)).padEnd(6)} ${String(s.n).padStart(5)}   ${s.la.toFixed(3)}    ${s.lb.toFixed(3)}   ${fmt(s.mean)} ± ${s.ci.toFixed(3)}`,
  );
}
