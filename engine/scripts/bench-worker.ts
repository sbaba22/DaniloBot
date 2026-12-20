import { parentPort, workerData } from 'node:worker_threads';
import { PairedTask, runPairedRound } from '../src/bench';

const tasks = workerData as PairedTask[];
for (const t of tasks) parentPort!.postMessage(runPairedRound(t));
