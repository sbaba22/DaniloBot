/** Chiamate al server per i campionati (serve l'accesso). */
import type { ChampAction, ChampSummary, ChampionshipView } from '@danilobot/engine';
import { api } from './account';

export const fetchMyChampionships = () => api<ChampSummary[]>('/api/championships');
export const createChampionship = (name: string) => api<ChampionshipView>('/api/championships', { name });
export const fetchChampionship = (code: string) =>
  api<ChampionshipView>(`/api/championships/${encodeURIComponent(code.toUpperCase())}`);
/** Restituisce il campionato aggiornato, o null se è stato eliminato. */
export const champAction = (code: string, action: ChampAction) =>
  api<ChampionshipView | null>(`/api/championships/${encodeURIComponent(code)}`, action);

export const today = () => localDate(new Date().toISOString());

/** Giorno (AAAA-MM-GG) nel fuso orario del telefono. */
export const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
