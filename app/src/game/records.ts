/** Registro delle partite sul dispositivo (localStorage). */

import type { GameRecord } from '@danilobot/engine';

const KEY = 'danilobot.records.v1';

export function loadRecords(): GameRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as GameRecord[];
  } catch {
    return [];
  }
}

export function saveRecord(record: GameRecord): void {
  const all = loadRecords().filter((r) => r.id !== record.id);
  all.unshift(record);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function deleteRecord(id: string): void {
  localStorage.setItem(KEY, JSON.stringify(loadRecords().filter((r) => r.id !== id)));
}

